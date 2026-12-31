import { Hono } from "hono";
import type {
  LibraryTopic,
  SummaryJson,
  VideoDigestItem,
  VideoDigestResponse,
  WeekRecap,
  WeekRecapView,
} from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { libraryClips } from "../lib/library.js";
import { jobs } from "../lib/jobs.js";
import { toSummary } from "../lib/mappers.js";
import { resolveClipImage } from "../lib/storage.js";
import { supabase } from "../lib/supabase.js";
import { enqueueVideo } from "../services/enqueue-video.js";
import { pendingEpisodes } from "../services/pending-episodes.js";

// "Your week" (ADR 0072, 0082): read it, keep a video, or wave one away.

export const digestRoutes = new Hono<AppEnv>();

digestRoutes.use("*", authMiddleware);

const watchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;

/** The recap as it reads now: its topics by today's keys, its picks still unread. */
async function currentRecap(userId: string, recap: WeekRecap): Promise<WeekRecapView> {
  const ids = recap.openFirst.map((o) => o.clipId);
  const [{ data: clips }, { data: library }] = await Promise.all([
    ids.length
      ? libraryClips()
          .eq("user_id", userId)
          .in("id", ids)
          .is("read_at", null)
          .is("deleted_at", null)
          .is("archived_at", null)
      : Promise.resolve({ data: [] }),
    supabase.from("library_topics").select("topics").eq("user_id", userId).maybeSingle(),
  ]);
  const rows = new Map((clips ?? []).map((r) => [r.id as string, r as Record<string, unknown>]));
  // Grouping again gives topics new keys: found by key, else by name.
  const now = (library?.topics as LibraryTopic[] | undefined) ?? [];
  const topics = recap.topics.flatMap((t) => {
    const found = now.find((n) => n.key === t.key) ?? now.find((n) => n.title === t.title);
    return found ? [{ ...t, key: found.key }] : [];
  });
  const openFirst = await Promise.all(
    recap.openFirst.flatMap(({ clipId, why }) => {
      const row = rows.get(clipId);
      return row ? [resolveClipImage(toSummary(row)).then((clip) => ({ clip, why }))] : [];
    }),
  );
  return { ...recap, topics, openFirst };
}

// GET / — the newest week: its recap, and its videos that have not been dismissed
digestRoutes.get("/", async (c) => {
  const userId = c.get("userId");

  const [{ data: settings }, { data: newest }, { data: week }, episodes] = await Promise.all([
    supabase.from("user_settings").select("weekly_digest").eq("user_id", userId).maybeSingle(),
    supabase
      .from("digest_items")
      .select("digest_date")
      .eq("user_id", userId)
      .order("digest_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("weekly_recaps")
      .select("recap")
      .eq("user_id", userId)
      .order("week_end", { ascending: false })
      .limit(1)
      .maybeSingle(),
    pendingEpisodes(userId),
  ]);
  const enabled = settings?.weekly_digest === true;
  const digestDate = (newest?.digest_date as string | undefined) ?? null;
  const stored = (week?.recap as WeekRecap | undefined) ?? null;
  const recap = stored ? await currentRecap(userId, stored) : null;
  const answer = (items: VideoDigestItem[]) =>
    c.json({ enabled, digestDate, items, recap, episodes } satisfies VideoDigestResponse);
  // A week with no new videos doesn't show the week before's.
  if (!digestDate || (recap && digestDate < recap.weekEnd)) return answer([]);

  const { data: rows, error } = await supabase
    .from("digest_items")
    .select(
      "id, youtube_video_id, video_title, video_channel, published_at, score, because_clip_id, summary_json, kept_clip_id",
    )
    .eq("user_id", userId)
    .eq("digest_date", digestDate)
    .is("dismissed_at", null)
    .order("score", { ascending: false });
  if (error) return c.json({ error: "Failed to fetch digest" }, 500);

  const becauseIds = [...new Set((rows ?? []).map((r) => r.because_clip_id).filter(Boolean))];
  const titles = new Map<string, string>();
  if (becauseIds.length > 0) {
    const { data: clips } = await libraryClips("id, video_title")
      .eq("user_id", userId)
      .in("id", becauseIds as string[]);
    for (const clip of clips ?? []) {
      if (clip.video_title) titles.set(clip.id as string, clip.video_title as string);
    }
  }

  const items: VideoDigestItem[] = (rows ?? []).map((r) => ({
    id: r.id as string,
    videoId: r.youtube_video_id as string,
    videoUrl: watchUrl(r.youtube_video_id as string),
    title: r.video_title as string,
    channel: (r.video_channel as string | null) ?? null,
    publishedAt: (r.published_at as string | null) ?? null,
    summaryJson: r.summary_json as SummaryJson,
    becauseTitle: titles.get(r.because_clip_id as string) ?? null,
    keptClipId: (r.kept_clip_id as string | null) ?? null,
  }));
  return answer(items);
});

// POST /build — make this week's now, rather than wait for Sunday
digestRoutes.post("/build", async (c) => {
  const userId = c.get("userId");
  const { data } = await supabase
    .from("user_settings")
    .select("weekly_digest")
    .eq("user_id", userId)
    .maybeSingle();
  if (data?.weekly_digest !== true) return c.json({ error: "Your week is turned off" }, 409);
  await jobs.send({ name: "digest/build.requested", data: { userId } });
  return c.json({ building: true }, 202);
});

// POST /:id/keep — save the video to the library, through the normal queue
digestRoutes.post("/:id/keep", async (c) => {
  const userId = c.get("userId");
  const { data: item } = await supabase
    .from("digest_items")
    .select("id, youtube_video_id, video_title, video_channel, kept_clip_id")
    .eq("id", c.req.param("id"))
    .eq("user_id", userId)
    .maybeSingle();
  if (!item) return c.json({ error: "Digest item not found" }, 404);
  if (item.kept_clip_id) return c.json({ clipId: item.kept_clip_id });

  const result = await enqueueVideo({
    userId,
    videoUrl: watchUrl(item.youtube_video_id as string),
    videoTitle: item.video_title as string,
    videoChannel: (item.video_channel as string | null) ?? undefined,
  });
  if (!result.ok) return c.json(result.body, result.status);

  const clipId = result.row.id as string;
  await supabase.from("digest_items").update({ kept_clip_id: clipId }).eq("id", item.id);
  return c.json({ clipId }, 201);
});

// POST /:id/dismiss — take the video out of the digest
digestRoutes.post("/:id/dismiss", async (c) => {
  const userId = c.get("userId");
  const { data: row } = await supabase
    .from("digest_items")
    .update({ dismissed_at: new Date().toISOString() })
    .eq("id", c.req.param("id"))
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (!row) return c.json({ error: "Digest item not found" }, 404);
  return c.json({ dismissed: true });
});
