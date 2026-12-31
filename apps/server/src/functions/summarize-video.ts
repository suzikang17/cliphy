import { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { SUMMARY_LANGUAGES } from "@cliphy/shared";
import { NonRetriableError } from "../lib/job-errors.js";
import { fetchChannelAvatar } from "../services/youtubeChannel.js";
import { jobs } from "../lib/jobs.js";
import { logger } from "../lib/logger.js";
import { Sentry } from "../lib/sentry.js";
import { supabase } from "../lib/supabase.js";
import { trackClipOutcome } from "../lib/analytics.js";
import {
  fetchTranscript,
  MAX_TRANSCRIPT_LENGTH,
  TranscriptNotAvailableError,
} from "../services/transcript.js";
import { summarizeTranscript } from "../services/summarizer.js";
import { autoTagClip } from "../services/auto-tag.js";

const log = logger.child({ fn: "summarize-video" });

// Global concurrency ceiling, derived from the Anthropic ITPM limit:
// ITPM ÷ worst-case input tokens per summary (250k-char transcript ≈ ~63k tokens).
// Tier 2 (450k ITPM) ≈ 7; backed off to 5 for burst headroom. Override via env
// when the Anthropic tier changes (Tier 3 → ~10, Tier 4 → ~25).
const SUMMARIZE_CONCURRENCY = Number(process.env.SUMMARIZE_CONCURRENCY) || 5;

function classifyError(message: string): string {
  if (/credit.?balance|billing|insufficient.?funds/i.test(message)) return "billing";
  if (/rate.?limit|429/i.test(message)) return "rate_limit";
  if (/not a bot/i.test(message)) return "blocked";
  if (
    /timeout|econnrefused|enotfound|econnreset|connect|network|socket|dns|fetch failed/i.test(
      message,
    )
  )
    return "network";
  if (/parse|json/i.test(message)) return "parse_failure";
  if (/500|503|overloaded|internal/i.test(message)) return "upstream";
  if (
    /captions?|subtitles?|transcript.*(not available|empty)|unavailable or private/i.test(message)
  )
    return "no_captions";
  return "unknown";
}

export const summarizeVideo = jobs.define(
  {
    id: "summarize-video",
    retries: 3,
    // Per-user fairness (no single user starves others) + a global ceiling sized to
    // the Anthropic ITPM limit so the fan-out + retries don't trip 429s.
    concurrency: [{ key: "event.data.userId", limit: 2 }, { limit: SUMMARIZE_CONCURRENCY }],
    timeouts: { finish: "5m" },
    onFailure: async ({ event }) => {
      const { summaryId } = event.data.event.data as { summaryId: string };
      const { videoId, counted } = event.data.event.data as {
        videoId?: string;
        counted?: boolean;
      };
      const errorMessage = event.data.error.message || "Failed to generate summary";

      // Classify errors for Sentry grouping
      const isExpected = /no captions|transcript.*not available|subtitles.*disabled/i.test(
        errorMessage,
      );

      const errorCategory = classifyError(errorMessage);
      await trackClipOutcome(summaryId, "summary_failed", { category: errorCategory });

      if (errorCategory === "billing") {
        // P0: AI service is down for all users
        Sentry.captureException(new Error(errorMessage), {
          level: "fatal",
          extra: { summaryId },
          tags: {
            component: "jobs",
            error_category: "billing",
            severity: "p0",
            video_id: videoId,
          },
          fingerprint: ["summarize-video", "billing"],
        });
      } else if (isExpected) {
        // Track expected failures without alerting
        Sentry.captureException(new Error(`No captions: ${videoId}`), {
          level: "warning",
          extra: { summaryId, errorMessage },
          tags: { component: "jobs", error_category: "no_captions", video_id: videoId },
          fingerprint: ["summarize-video", "no_captions"],
        });
      } else {
        Sentry.captureException(new Error(errorMessage), {
          extra: { summaryId },
          tags: {
            component: "jobs",
            error_category: errorCategory,
            video_id: videoId,
          },
          fingerprint: ["summarize-video", errorCategory],
        });
      }
      await Sentry.flush(2000);

      // Look up user_id from the summary row to rollback usage count
      const { data: summary } = await supabase
        .from("clips")
        .select("user_id")
        .eq("id", summaryId)
        .single();

      await supabase
        .from("clips")
        .update({ status: "failed", error_message: errorMessage, error_category: errorCategory })
        .eq("id", summaryId);

      // Rollback usage count — failed summaries shouldn't count against the user.
      // A run that took no count (a map's video, ADR 0080) has none to give back.
      if (summary?.user_id && counted !== false) {
        await supabase.rpc("decrement_monthly_count", { p_user_id: summary.user_id });
      }
    },
    triggers: [{ event: "video/summarize.requested" }],
  },
  async ({ event, step }) => {
    const { summaryId, videoId, videoTitle } = event.data as {
      summaryId: string;
      videoId: string;
      videoTitle: string;
    };

    // Step 1: Mark as processing and fetch transcript (use cached if available)
    const {
      text: transcript,
      truncated,
      summaryLanguage,
      transcriptLanguage,
      resolvedTitle,
    } = await step.run("fetch-transcript", async () => {
      // Read the requested summary language and source type from the summary row
      const { data: summaryRow } = await supabase
        .from("clips")
        .select(
          "source_type, summary_language, transcript, transcript_language, video_title, video_channel, video_duration_seconds",
        )
        .eq("id", summaryId)
        .single();
      const summaryLang = (summaryRow?.summary_language as string) ?? "en";

      await supabase.from("clips").update({ status: "processing" }).eq("id", summaryId);

      // Its own transcript first: a podcast episode's from the transcription
      // function, a map's video's from the build, any video's from before.
      const storedTranscript = summaryRow?.transcript as string | null | undefined;
      if (storedTranscript) {
        return {
          text: storedTranscript,
          truncated: storedTranscript.length >= MAX_TRANSCRIPT_LENGTH,
          summaryLanguage: summaryLang,
          transcriptLanguage: (summaryRow?.transcript_language as string | null) ?? "",
          resolvedTitle: (summaryRow?.video_title as string | null) || videoTitle,
        };
      }

      // Then one from any clip of the same video, in the language asked for
      const { data: cached } = await supabase
        .from("clips")
        .select(
          "transcript, transcript_language, video_title, video_channel, video_duration_seconds",
        )
        .eq("youtube_video_id", videoId)
        .eq("transcript_language", summaryLang)
        .not("transcript", "is", null)
        .neq("id", summaryId)
        .limit(1)
        .maybeSingle();

      if (cached?.transcript) {
        const text = cached.transcript as string;
        const wasTruncated = text.length >= MAX_TRANSCRIPT_LENGTH;
        log.info("Transcript cache hit", { videoId, chars: text.length });
        // What a fetch would have told us, where this clip doesn't say.
        const metaUpdate: Record<string, unknown> = {
          transcript_language: cached.transcript_language,
        };
        for (const col of ["video_title", "video_channel", "video_duration_seconds"] as const) {
          if (!summaryRow?.[col] && cached[col]) metaUpdate[col] = cached[col];
        }
        await supabase.from("clips").update(metaUpdate).eq("id", summaryId);
        return {
          text,
          truncated: wasTruncated,
          summaryLanguage: summaryLang,
          transcriptLanguage: cached.transcript_language as string,
          resolvedTitle:
            ((summaryRow?.video_title ?? cached.video_title) as string | null) || videoTitle,
        };
      }

      try {
        const result = await fetchTranscript(videoId, { language: summaryLang });
        log.info("Transcript fetched", {
          videoId,
          chars: result.text.length,
          truncated: result.truncated,
          language: result.language,
        });

        // Backfill metadata from InnerTube (the same call that got the transcript) —
        // authoritative title/channel/duration, no extra request. Only overwrite with
        // values we actually got, so a good client-supplied title isn't nulled out.
        const metaUpdate: Record<string, unknown> = { transcript_language: result.language };
        if (result.title) metaUpdate.video_title = result.title;
        if (result.channel) metaUpdate.video_channel = result.channel;
        if (result.durationSeconds) metaUpdate.video_duration_seconds = result.durationSeconds;
        await supabase.from("clips").update(metaUpdate).eq("id", summaryId);

        return {
          text: result.text,
          truncated: result.truncated,
          summaryLanguage: summaryLang,
          transcriptLanguage: result.language,
          resolvedTitle: result.title || videoTitle,
        };
      } catch (err) {
        if (err instanceof TranscriptNotAvailableError) {
          await supabase
            .from("clips")
            .update({ status: "failed", error_message: err.message })
            .eq("id", summaryId);
          throw new NonRetriableError(err.message);
        }
        throw err;
      }
    });

    // Step 2: Generate summary via Claude
    const summaryJson = await step.run("generate-summary", async () => {
      try {
        const summaryLangName =
          SUMMARY_LANGUAGES[summaryLanguage as keyof typeof SUMMARY_LANGUAGES] ?? "English";
        const transcriptLangName = transcriptLanguage
          ? (SUMMARY_LANGUAGES[transcriptLanguage as keyof typeof SUMMARY_LANGUAGES] ??
            transcriptLanguage)
          : undefined;
        const result = await summarizeTranscript(
          transcript,
          resolvedTitle || "Untitled Video",
          summaryLangName,
          transcriptLangName,
        );
        if (truncated) {
          result.truncated = true;
        }
        return result;
      } catch (err) {
        // Transient Anthropic errors — let the job retry with backoff
        if (err instanceof APIConnectionError) {
          throw err;
        }
        if (
          err instanceof APIError &&
          (err.status === 429 || err.status === 500 || err.status === 503)
        ) {
          throw err;
        }
        // Billing / auth errors from Anthropic — non-retryable
        if (err instanceof APIError && (err.status === 400 || err.status === 401)) {
          throw new NonRetriableError(
            "AI service temporarily unavailable. Please try again later.",
          );
        }
        // JSON parse failures from our parser — non-retryable
        if (err instanceof Error && err.message.startsWith("Failed to parse summary")) {
          throw new NonRetriableError("Failed to generate summary. Please try again.");
        }
        // Unknown errors — let the job retry
        throw err;
      }
    });

    // Step 3: Save result
    const unsaved = await step.run("save-result", async () => {
      // `saved_at` as this write leaves it. A Save after it sees the summary
      // and asks for the tags and embedding itself, so one of the two always does.
      const { data: written } = await supabase
        .from("clips")
        .update({ status: "completed", summary_json: summaryJson, transcript })
        .eq("id", summaryId)
        .select("saved_at")
        .maybeSingle();
      await trackClipOutcome(summaryId, "summary_completed");
      return written?.saved_at === null;
    });

    // Step 4: Auto-tag (Jev applies existing tags; unmatched topics become suggestions).
    // Best-effort — the summary is already saved, so a tagging failure never fails the run.
    // A clip only a map holds gets no tags and no embedding until it is saved.
    if (!unsaved) {
      await step.run("auto-tag", async () => {
        try {
          return await autoTagClip(summaryId);
        } catch (err) {
          log.warn("Auto-tag failed", { summaryId, error: (err as Error).message });
          Sentry.captureException(err, {
            tags: { component: "jobs", step: "auto-tag", video_id: videoId },
          });
          await Sentry.flush(2000);
          return { applied: [], suggested: [], skipped: "error" };
        }
      });
    }

    // The channel's picture, for the Library card. Never fails the run.
    await step.run("channel-avatar", async () => {
      try {
        const avatar = await fetchChannelAvatar(videoId);
        if (!avatar) return { avatar: null };
        const { data } = await supabase
          .from("clips")
          .select("source_metadata")
          .eq("id", summaryId)
          .single();
        const meta = (data?.source_metadata as Record<string, unknown> | null) ?? {};
        await supabase
          .from("clips")
          .update({ source_metadata: { ...meta, channelAvatarUrl: avatar } })
          .eq("id", summaryId);
        return { avatar };
      } catch (err) {
        log.warn("Channel avatar failed", { summaryId, error: (err as Error).message });
        return { avatar: null };
      }
    });

    // Step 5: Request embedding generation
    if (!unsaved) {
      await step.run("request-embedding", async () => {
        await jobs.send({
          name: "clip/embed.requested",
          data: { clipId: summaryId },
        });
      });
    }

    return { summaryId, status: "completed" };
  },
);
