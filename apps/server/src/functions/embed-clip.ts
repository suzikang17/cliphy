import { jobs } from "../lib/jobs.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { logger } from "../lib/logger.js";
import { generateEmbedding } from "../services/embedding.js";
import { enrichClip, enrichPlan } from "../services/enrich.js";
import { chooseTags } from "../services/chooseTags.js";
import { rankTags } from "../services/tagger.js";
import { tweetWords } from "../services/tweetPhotos.js";
import { findLesson } from "../services/lesson.js";
import type { SourceType, Summary } from "@cliphy/shared";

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

export const embedClip = jobs.define(
  { id: "embed-clip", retries: 3, triggers: [{ event: "clip/embed.requested" }] },
  async ({ event, step }) => {
    const { clipId } = event.data as { clipId: string };

    const clip = await step.run("fetch-clip", async () => {
      const { data, error } = await supabase
        .from("clips")
        .select(
          "id, source_type, content, summary_json, author, category, tags, video_title, user_id, enrichment_tier, source_metadata",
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
    const plan = enrichPlan(clip);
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
        const summaryJson = { summary: e.summary, keyPoints: [], timestamps: [] };
        // Apply the same Jev classification to every enriched source, preserving
        // existing user tags and offering new topics as suggestions.
        const chosen = await chooseTags({
          kind: clip.source_type,
          title: clip.video_title ?? undefined,
          summary: e.summary || (clip.content ?? "").slice(0, 600),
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
        return e;
      });
      // Keep the in-memory row in sync so buildEmbedText sees the fresh summary.
      clip.summary_json = { summary: enrichment.summary, keyPoints: [], timestamps: [] };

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
