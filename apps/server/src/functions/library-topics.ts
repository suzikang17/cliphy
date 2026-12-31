import type { LibraryTopic } from "@cliphy/shared";
import { jobs } from "../lib/jobs.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { TOPIC_CLIP_COLUMNS, clipInput, type TopicClipRow } from "../services/clip-input.js";
import { groupClips } from "../services/map-ai.js";

/**
 * Groups a person's own clips into topics (ADR 0078): what their saved
 * videos, posts and articles say together.
 */

/** The most recent clips read into one grouping. */
export const TOPIC_CLIP_LIMIT = 600;
const NEW_DAYS = 30;

export function slug(title: string, i: number): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "topic"}-${i + 1}`;
}

/** Group a person's clips and store the topics. Answers how many there are. */
export async function groupLibrary(userId: string): Promise<number> {
  const { data, error } = await libraryClips(TOPIC_CLIP_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "completed")
    .is("deleted_at", null)
    .order("saved_at", { ascending: false })
    .limit(TOPIC_CLIP_LIMIT);
  if (error) throw error;
  const rows = (data ?? []) as TopicClipRow[];
  const now = new Date().toISOString();
  if (rows.length < 3) {
    await supabase.from("library_topics").upsert(
      {
        user_id: userId,
        status: "ready",
        topics: [],
        error: null,
        refreshed_at: now,
        updated_at: now,
      },
      { onConflict: "user_id" },
    );
    return 0;
  }
  const drafts = await groupClips(rows.map((r, i) => clipInput(r, i + 1)));
  const cutoff = Date.now() - NEW_DAYS * 86_400_000;
  const topics: LibraryTopic[] = drafts.map((d, i) => {
    const clips = d.refs.map((ref) => rows[ref - 1]);
    return {
      key: slug(d.title, i),
      title: d.title,
      summary: d.summary,
      agree: d.agree,
      differ: d.differ,
      clipIds: clips.map((c) => c.id),
      clipCount: clips.length,
      newCount: clips.filter((c) => Date.parse(c.saved_at) >= cutoff).length,
      lessonCount: clips.filter((c) => c.summary_json?.lesson).length,
    };
  });
  const { error: upErr } = await supabase
    .from("library_topics")
    .upsert(
      { user_id: userId, status: "ready", topics, error: null, refreshed_at: now, updated_at: now },
      { onConflict: "user_id" },
    );
  if (upErr) throw upErr;
  return topics.length;
}

export const libraryTopics = jobs.define(
  {
    id: "library-topics",
    retries: 1,
    concurrency: { limit: 1, key: "event.data.userId" },
    triggers: [{ event: "topics/refresh.requested" }],
    onFailure: async ({ event }) => {
      const { userId } = event.data.event.data as { userId: string };
      await supabase
        .from("library_topics")
        .update({
          status: "failed",
          error: event.data.error.message || "Error",
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId);
    },
  },
  async ({ event, step }) => {
    const { userId } = event.data as { userId: string };
    await step.run("group", () => groupLibrary(userId));
  },
);
