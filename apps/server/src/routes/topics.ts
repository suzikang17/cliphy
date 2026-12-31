import { Hono } from "hono";
import type { LibraryTopic, LibraryTopics } from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { jobs } from "../lib/jobs.js";
import { toClip } from "../lib/mappers.js";
import { clipInput, type TopicClipRow } from "../functions/library-topics.js";
import { writePlan } from "../services/map-ai.js";

/** Library topics (ADR 0078): a person's clips grouped by what they say. */
export const topicRoutes = new Hono<AppEnv>();
topicRoutes.use("*", authMiddleware);

/** A grouping still "working" after this long is taken as lost, and may be started again. */
const STALE_MS = 15 * 60_000;

interface TopicsRow {
  status: "working" | "ready" | "failed";
  topics: LibraryTopic[];
  error: string | null;
  refreshed_at: string | null;
  updated_at: string;
}

async function loadRow(userId: string): Promise<TopicsRow | null> {
  const { data } = await supabase
    .from("library_topics")
    .select("status,topics,error,refreshed_at,updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as TopicsRow | null) ?? null;
}

export function toLibraryTopics(row: TopicsRow | null): LibraryTopics {
  if (!row) return { status: "none", topics: [], refreshedAt: null, error: null };
  return {
    status: row.status,
    topics: row.topics ?? [],
    refreshedAt: row.refreshed_at,
    error: row.error,
  };
}

topicRoutes.get("/", async (c) => c.json(toLibraryTopics(await loadRow(c.get("userId")))));

topicRoutes.post("/refresh", async (c) => {
  const userId = c.get("userId");
  const row = await loadRow(userId);
  if (row?.status === "working" && Date.now() - Date.parse(row.updated_at) < STALE_MS) {
    return c.json({ status: "working" });
  }
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("library_topics")
    .upsert(
      { user_id: userId, status: "working", error: null, updated_at: now },
      { onConflict: "user_id" },
    );
  if (error) return c.json({ error: "Failed to start" }, 500);
  await jobs.send({
    name: "topics/refresh.requested",
    data: { userId },
    id: `topics-${userId}-${now}`,
  });
  return c.json({ status: "working" });
});

async function topicWithClips(userId: string, key: string) {
  const row = await loadRow(userId);
  const topic = row?.topics?.find((t) => t.key === key);
  if (!topic) return null;
  const { data } = await libraryClips()
    .eq("user_id", userId)
    .in("id", topic.clipIds)
    .is("deleted_at", null);
  const order = new Map(topic.clipIds.map((id, i) => [id, i]));
  const rows = ((data ?? []) as Record<string, unknown>[]).sort(
    (a, b) => (order.get(a.id as string) ?? 0) - (order.get(b.id as string) ?? 0),
  );
  return { topic, rows };
}

topicRoutes.get("/:key", async (c) => {
  const found = await topicWithClips(c.get("userId"), c.req.param("key"));
  if (!found) return c.json({ error: "Topic not found" }, 404);
  return c.json({ topic: found.topic, clips: found.rows.map(toClip) });
});

topicRoutes.post("/:key/plan", async (c) => {
  const userId = c.get("userId");
  const found = await topicWithClips(userId, c.req.param("key"));
  if (!found) return c.json({ error: "Topic not found" }, 404);
  const inputs = found.rows.map((r, i) => clipInput(r as unknown as TopicClipRow, i + 1));
  const plan = await writePlan(found.topic.title, inputs);
  const { data, error } = await supabase
    .from("clips")
    .insert({
      user_id: userId,
      source_type: "note",
      content: plan,
      video_title: `Plan · ${found.topic.title}`,
      source_metadata: { planFromTopic: found.topic.key, clipIds: found.topic.clipIds },
      status: "completed",
      enrichment_tier: "metadata",
      tags: [],
    })
    .select("*")
    .single();
  if (error || !data) return c.json({ error: "Failed to save the plan" }, 500);
  return c.json({ clip: toClip(data as Record<string, unknown>) });
});
