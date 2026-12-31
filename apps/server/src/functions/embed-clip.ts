import { jobs } from "../lib/jobs.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { logger } from "../lib/logger.js";
import { generateEmbedding } from "../services/embedding.js";
import { enrichClip, enrichPlan } from "../services/enrich.js";
import { chooseTags } from "../services/chooseTags.js";
import { autoTagClip } from "../services/auto-tag.js";
import { rankTags } from "../services/tagger.js";
import { tweetWords } from "../services/tweetPhotos.js";
import { findLesson } from "../services/lesson.js";
import { summarizeThread } from "../services/thread-summary.js";
import type { SourceType, Summary, SummaryJson } from "@cliphy/shared";

const log = logger.child({ fn: "embed-clip" });

type ClipRow = {
  source_type: string;
  enrichment_tier?: string;
  tags?: string[] | null;
  author: string | null;
  content: string | null;
  summary_json?: Summary["summaryJson"] | null;
  video_title?: string | null;
  user_id?: string;
  saved_at?: string | null;
  source_metadata?: Record<string, unknown> | null;
};

export function buildEmbedText(clip: ClipRow): string {
  if (clip.source_type === "tweet") {
    return `${clip.author ?? ""}: ${tweetWords(clip.content, clip.source_metadata?.mediaText)}`.trim();
  }
  // A note IS its text — there is no summary to stand in for it.
  if (clip.source_type === "note") {
    return (clip.content ?? "").trim();
  }
  const sj = clip.summary_json;
  const keyPoints = sj?.keyPoints?.join(" ") ?? "";
  const fromSummary = `${sj?.summary ?? ""} ${keyPoints}`.trim();
  if (fromSummary) return fromSummary;
  // Bookmark-tier clips never get a Claude pass, so there is no summary to
  // embed. Fall back to the title — embedding the empty string would produce a
  // meaningless vector and quietly make every bookmark unsearchable.
  return (clip.video_title ?? "").trim();
}

/** A map's post is done being read, with a summary or without. */
async function finishReading(clipId: string): Promise<void> {
  const { error } = await supabase
    .from("clips")
    .update({ status: "completed" })
    .eq("id", clipId)
    .eq("status", "processing");
  if (error) throw new Error(`Failed to finish ${clipId}: ${error.message}`);
}

export const embedClip = jobs.define(
  {
    id: "embed-clip",
    retries: 3,
    triggers: [{ event: "clip/embed.requested" }],
    onFailure: async ({ event }) => {
      const { clipId, finish } = event.data.event.data as { clipId: string; finish?: boolean };
      if (finish) await finishReading(clipId);
    },
  },
  async ({ event, step }) => {
    // `tag`: it has its summary, and was only now saved: give it its tags.
    // `finish`: it is still "processing", from extract-clip (a map's post).
    // `again`: asked for once more; the summary it has stays until the new one.
    const { clipId, tag, finish, again } = event.data as {
      clipId: string;
      tag?: boolean;
      finish?: boolean;
      again?: boolean;
    };

    const clip = await step.run("fetch-clip", async () => {
      const { data, error } = await supabase
        .from("clips")
        .select(
          "id, source_type, content, summary_json, author, category, tags, video_title, user_id, enrichment_tier, source_metadata, saved_at",
        )
        .eq("id", clipId)
        .single();
      if (error) throw new Error(`Failed to fetch clip ${clipId}: ${error.message}`);
      return data as ClipRow & { id: string };
    });

    // Web/tweet clips arrive without a summary — enrich them (summary, tags,
    // category) before embedding so the embed text and inbox are populated.
    // Bookmark-tier clips get an embedding but never a Claude pass — that is
    // the whole point of the metadata tier. Removing this guard silently
    // re-introduces a summarization cost on every pinned site.
    // Notes and voice notes are read too: a note each time it changes (keeping
    // the tags already on it), a voice note once its words are in.
    const plan = enrichPlan(again ? { ...clip, summary_json: null } : clip);
    // A clip only a map holds gets its summary, but no tags and no embedding.
    let unsaved = clip.saved_at === null;
    let needsTags = Boolean(tag) && plan === "skip";
    if (plan !== "skip") {
      const enrichment = await step.run("enrich-clip", async () => {
        const { data: tagRows } = await libraryClips("tags")
          .eq("user_id", clip.user_id ?? "")
          .is("deleted_at", null)
          .limit(500);
        // Most used first: that is the order Jev is asked in.
        const existingTags = rankTags(tagRows ?? []);
        const e = await enrichClip({
          sourceType: clip.source_type as SourceType,
          title: clip.video_title ?? undefined,
          text:
            clip.source_type === "tweet"
              ? tweetWords(clip.content, clip.source_metadata?.mediaText)
              : (clip.content ?? ""),
          existingTags,
        });
        // A Reddit thread gets what people agree on and where they don't.
        let thread: SummaryJson | null = null;
        if (clip.source_metadata?.kind === "reddit" && !clip.source_metadata.comment) {
          try {
            thread = await summarizeThread(clip.video_title ?? "", clip.content ?? "");
          } catch (err) {
            log.warn("Thread summary skipped", { clipId, error: (err as Error).message });
          }
        }
        const summaryJson: SummaryJson = thread ?? {
          summary: e.summary,
          keyPoints: [],
          timestamps: [],
        };
        if (unsaved) {
          // The names it came up with are kept, to offer once it is saved.
          if (e.tags.length) summaryJson.topics = e.tags;
          // `saved_at` as this write leaves it: a Save after it sees the
          // summary and asks for the tags itself.
          const { data: written, error } = await supabase
            .from("clips")
            .update({ category: e.category, summary_json: summaryJson })
            .eq("id", clipId)
            .select("saved_at")
            .maybeSingle();
          if (error) throw new Error(`Failed to enrich ${clipId}: ${error.message}`);
          return { summaryJson, unsaved: written?.saved_at === null };
        }
        // Apply the same Jev classification to every enriched source, preserving
        // existing user tags and offering new topics as suggestions.
        const chosen = await chooseTags({
          kind: clip.source_type,
          title: clip.video_title ?? undefined,
          summary: summaryJson.summary || (clip.content ?? "").slice(0, 600),
          existingTags,
          proposed: e.tags,
          current: clip.tags ?? [],
        });
        const { error } = await supabase
          .from("clips")
          .update({
            category: e.category,
            ...(chosen
              ? { tags: chosen.tags, suggested_tags: chosen.suggested }
              : { tags: e.tags }),
            summary_json: summaryJson,
          })
          .eq("id", clipId);
        if (error) throw new Error(`Failed to enrich ${clipId}: ${error.message}`);
        return { summaryJson, unsaved: false };
      });
      // Keep the in-memory row in sync so buildEmbedText sees the fresh summary.
      clip.summary_json = enrichment.summaryJson;
      // Saved while it was being read.
      if (unsaved && !enrichment.unsaved) needsTags = true;
      unsaved = enrichment.unsaved;

      // A tweet that teaches something gets its lesson and a prompt to apply
      // it. Best effort: a clip without one is still a whole clip.
      if (clip.source_type === "tweet") {
        await step.run("find-lesson", async () => {
          try {
            const lesson = await findLesson({
              title: clip.video_title ?? undefined,
              author: clip.author,
              text: tweetWords(clip.content, clip.source_metadata?.mediaText),
            });
            if (!lesson) return false;
            const { error } = await supabase
              .from("clips")
              .update({ summary_json: { ...clip.summary_json, lesson } })
              .eq("id", clipId);
            if (error) throw new Error(error.message);
            return true;
          } catch (err) {
            log.warn("Lesson skipped", { clipId, error: (err as Error).message });
            return false;
          }
        });
      }
    }

    if (finish) await step.run("finish", () => finishReading(clipId));
    if (unsaved) return { clipId, status: "unsaved" };

    if (needsTags) {
      await step.run("auto-tag", async () => {
        try {
          return await autoTagClip(clipId);
        } catch (err) {
          log.warn("Auto-tag failed", { clipId, error: (err as Error).message });
          return { applied: [], suggested: [], skipped: "error" };
        }
      });
    }

    // Embedding only powers semantic search + related-clips; it must not sink the
    // enrichment above. If it fails (e.g. VOYAGE_API_KEY unset), log and move on so
    // the clip still lands enriched — search/related just degrade until it's fixed.
    const embedded = await step.run("store-embedding", async () => {
      try {
        const embedText = buildEmbedText(clip);
        const embedding = await generateEmbedding(embedText);
        const { error } = await supabase.from("clips").update({ embedding }).eq("id", clipId);
        if (error) throw new Error(error.message);
        return true;
      } catch (err) {
        log.warn("Embedding skipped", { clipId, error: (err as Error).message });
        return false;
      }
    });

    return { clipId, status: embedded ? "embedded" : "enriched-no-embedding" };
  },
);
