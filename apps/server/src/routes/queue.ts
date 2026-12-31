import { Hono } from "hono";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { requirePro } from "../middleware/require-pro.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { jobs } from "../lib/jobs.js";
import { extractVideoId, PLAN_LIMITS, PRO_FEATURES } from "@cliphy/shared";
import { toSummary } from "../lib/mappers.js";
import type { LibraryCounts, SourceType, Summary } from "@cliphy/shared";
import { enqueueVideo } from "../services/enqueue-video.js";
import { nowReading, readInFull, type ClipRow } from "../services/read-in-full.js";
import { giveBackToMap } from "../services/remove-clip.js";
import { promote } from "../services/save-clip.js";
import { resolveClipImages } from "../lib/storage.js";

// Columns to select on list/search queries — omits heavy vector + raw transcript columns.
const CLIP_LIST_COLS =
  "id, user_id, youtube_video_id, source_type, source_url, content, author, published_at, source_metadata, hero_image_url, excerpt, category, suggested_tags, video_title, video_url, video_channel, video_duration_seconds, status, summary_json, summary_language, translations, error_message, tags, user_notes, deleted_at, created_at, updated_at, saved_at, read_at";

// ─── Routes ────────────────────────────────────────────────

export const queueRoutes = new Hono<AppEnv>();

// All queue routes require authentication
queueRoutes.use("*", authMiddleware);

/** A clip's text in the lean list: enough for a card, not the whole article. */
const LEAN_CONTENT_CHARS = 800;

/**
 * The list without what only a clip's own page shows: text cut to a card's
 * worth, no translations, the summary without key points or timestamps. The
 * page fetches the whole clip (GET /summaries/:id).
 */
function lean(item: Summary): Summary {
  const out: Summary = { ...item };
  if (out.content && out.content.length > LEAN_CONTENT_CHARS) {
    out.content = out.content.slice(0, LEAN_CONTENT_CHARS);
  }
  delete (out as { translations?: unknown }).translations;
  if (out.summaryJson) {
    out.summaryJson = { summary: out.summaryJson.summary, keyPoints: [], timestamps: [] };
  }
  return out;
}

/** Most clips one page may ask for. */
const MAX_PAGE = 100;

const SOURCES: ReadonlySet<string> = new Set<SourceType>([
  "youtube",
  "tweet",
  "podcast",
  "web",
  "image",
  "note",
  "voice",
]);

// GET / — List user's queue items, newest first.
//   ?lean=1      the light list (the phone's Library)
//   ?limit=N     one page of N (with ?offset=); the answer adds nextOffset,
//                null on the last page. Without limit: every clip, as before.
//   ?category=X  only clips of that category
//   ?source=X    only clips from there (a SourceType, or "reddit": its threads
//                are web clips, and "web" leaves them out; anything else is ignored)
//   ?unread=1    only clips not opened yet
queueRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const leanList = c.req.query("lean") === "1";
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Math.min(Math.max(Number(limitParam) || 0, 1), MAX_PAGE) : null;
  const offset = Math.max(Number(c.req.query("offset")) || 0, 0);
  const category = c.req.query("category");

  let query = libraryClips(CLIP_LIST_COLS).eq("user_id", userId).is("deleted_at", null);
  if (category) query = query.eq("category", category);
  const source = c.req.query("source");
  if (source === "reddit") {
    query = query.eq("source_type", "web").eq("source_metadata->>kind", "reddit");
  } else if (source && SOURCES.has(source)) {
    query = query.eq("source_type", source);
    if (source === "web") {
      query = query.or("source_metadata->>kind.is.null,source_metadata->>kind.neq.reddit");
    }
  }
  if (c.req.query("unread") === "1") query = query.is("read_at", null).is("archived_at", null);
  query = query.order("saved_at", { ascending: false }).order("id", { ascending: false });
  // One more than the page, to know whether another follows.
  if (limit) query = query.range(offset, offset + limit);

  const { data: rows, error } = await query;

  if (error) {
    return c.json({ error: "Failed to fetch queue" }, 500);
  }

  const found = rows ?? [];
  const more = limit != null && found.length > limit;
  const page = more ? found.slice(0, limit) : found;
  const all = page.map((r) => toSummary(r));
  const items = await resolveClipImages(leanList ? all.map(lean) : all);
  if (limit == null) return c.json({ items });
  return c.json({ items, nextOffset: more ? offset + limit : null });
});

// GET /counts — how many clips the Library has, and how many are unread.
queueRoutes.get("/counts", async (c) => {
  const count = () =>
    libraryClips("id", { count: "exact", head: true })
      .eq("user_id", c.get("userId"))
      .is("deleted_at", null);
  const [clips, unread] = await Promise.all([
    count(),
    count().is("read_at", null).is("archived_at", null),
  ]);
  if (clips.error || unread.error) return c.json({ error: "Failed to count clips" }, 500);
  const body: LibraryCounts = { clips: clips.count ?? 0, unread: unread.count ?? 0 };
  return c.json(body);
});

// GET /:id — Get specific queue item
queueRoutes.get("/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");

  const { data: row, error } = await supabase
    .from("clips")
    .select(CLIP_LIST_COLS)
    .eq("id", id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .single();

  if (error || !row) {
    return c.json({ error: "Queue item not found" }, 404);
  }

  return c.json({ summary: toSummary(row) });
});

// POST / — Add a single video to the queue
queueRoutes.post("/", async (c) => {
  const userId = c.get("userId");

  let body: {
    videoUrl?: string;
    videoTitle?: string;
    videoChannel?: string;
    videoDurationSeconds?: number;
    transcript?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (!body.videoUrl || typeof body.videoUrl !== "string") {
    return c.json({ error: "videoUrl is required" }, 400);
  }

  const result = await enqueueVideo({
    userId,
    videoUrl: body.videoUrl,
    videoTitle: body.videoTitle,
    videoChannel: body.videoChannel,
    videoDurationSeconds: body.videoDurationSeconds,
    wantPosition: true,
  });
  if (!result.ok) return c.json(result.body, result.status);

  return c.json({ summary: toSummary(result.row), position: result.position }, 201);
});

// POST /batch — Add multiple videos (Pro-only)
queueRoutes.post("/batch", requirePro(PRO_FEATURES.BATCH_QUEUE), async (c) => {
  const userId = c.get("userId");

  let body: { videos?: Array<{ videoUrl?: string }> };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (!Array.isArray(body.videos) || body.videos.length === 0) {
    return c.json({ error: "videos array is required and must not be empty" }, 400);
  }

  if (body.videos.length > 10) {
    return c.json({ error: "Maximum 10 videos per batch" }, 400);
  }

  // Validate all URLs first
  const parsed: Array<{ videoId: string; videoUrl: string }> = [];
  for (const video of body.videos) {
    if (!video.videoUrl || typeof video.videoUrl !== "string") {
      return c.json({ error: "Each video must have a videoUrl" }, 400);
    }
    const videoId = extractVideoId(video.videoUrl);
    if (!videoId) {
      return c.json({ error: `Invalid YouTube URL: ${video.videoUrl}` }, 400);
    }
    parsed.push({ videoId, videoUrl: video.videoUrl });
  }

  // Deduplicate within the batch itself
  const uniqueByVideoId = new Map<string, { videoId: string; videoUrl: string }>();
  for (const item of parsed) {
    if (!uniqueByVideoId.has(item.videoId)) {
      uniqueByVideoId.set(item.videoId, item);
    }
  }
  const allVideos = [...uniqueByVideoId.values()];

  // The ones a map already holds are marked saved: not added again, not counted.
  const held = await Promise.all(allVideos.map((v) => promote(userId, "youtube", v.videoId)));
  const promoted = held.filter((row) => row !== null);
  const uniqueVideos = allVideos.filter((_, i) => !held[i]);

  // Check for existing duplicates in DB
  const videoIds = uniqueVideos.map((v) => v.videoId);
  const { data: existingRows } = await libraryClips("youtube_video_id")
    .eq("user_id", userId)
    .in("youtube_video_id", videoIds)
    .neq("status", "failed")
    .is("deleted_at", null);

  const existingSet = new Set((existingRows ?? []).map((r) => r.youtube_video_id as string));

  const toInsert = uniqueVideos.filter((v) => !existingSet.has(v.videoId));

  if (toInsert.length === 0) {
    if (promoted.length === 0) return c.json({ summaries: [], skipped: uniqueVideos.length });
    return c.json(
      {
        summaries: promoted.map(toSummary),
        added: promoted.length,
        skipped: uniqueVideos.length,
      },
      201,
    );
  }

  // Rate limit check — atomic batch increment via DB function
  const { data: batchUser } = await supabase
    .from("users")
    .select("monthly_limit_bonus")
    .eq("id", userId)
    .single();
  const limit = PLAN_LIMITS.pro + ((batchUser?.monthly_limit_bonus as number) ?? 0);
  const { data: allowed } = await supabase.rpc("increment_monthly_count_batch", {
    p_user_id: userId,
    p_limit: limit,
    p_count: toInsert.length,
  });

  const allowedCount = (allowed as number) ?? 0;

  if (allowedCount <= 0 && promoted.length > 0) {
    return c.json(
      {
        summaries: promoted.map(toSummary),
        added: promoted.length,
        skipped: uniqueVideos.length,
        rateLimited: true,
      },
      201,
    );
  }

  if (allowedCount <= 0) {
    return c.json(
      {
        error: "Monthly summary limit reached",
        code: "RATE_LIMITED",
        limit,
        plan: "pro",
      },
      429,
    );
  }

  // Cap to what the rate limiter allowed
  const cappedInsert = toInsert.slice(0, allowedCount);
  const rateLimited = cappedInsert.length < toInsert.length;

  // Fetch user's preferred summary language
  const { data: batchSettingsRow } = await supabase
    .from("user_settings")
    .select("summary_language")
    .eq("user_id", userId)
    .single();
  const batchSummaryLanguage = (batchSettingsRow?.summary_language as string) ?? "en";

  // Bulk insert (titles/channels are backfilled by the worker from InnerTube)
  const { data: rows, error: insertError } = await supabase
    .from("clips")
    .insert(
      cappedInsert.map((v) => ({
        user_id: userId,
        youtube_video_id: v.videoId,
        video_url: v.videoUrl,
        summary_language: batchSummaryLanguage,
        status: "pending" as const,
      })),
    )
    .select("*");

  if (insertError || !rows) {
    // Rollback the rate limit increment since the insert failed
    await supabase.rpc("decrement_monthly_count_batch", {
      p_user_id: userId,
      p_count: cappedInsert.length,
    });
    return c.json({ error: "Failed to add videos to queue" }, 500);
  }

  // Start a summarize job for each inserted row
  await jobs.send(
    rows.map((row) => ({
      name: "video/summarize.requested" as const,
      data: {
        summaryId: row.id as string,
        videoId: row.youtube_video_id as string,
        videoTitle: (row.video_title as string) ?? "Untitled Video",
        userId,
      },
    })),
  );

  return c.json(
    {
      summaries: [...promoted, ...rows].map(toSummary),
      added: promoted.length + rows.length,
      skipped: uniqueVideos.length - rows.length,
      ...(rateLimited && { rateLimited: true }),
    },
    201,
  );
});

// POST /:id/retry — Retry a queued item (starts the summarize job again)
queueRoutes.post("/:id/retry", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");

  const { data: row, error: fetchError } = await supabase
    .from("clips")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (fetchError || !row) {
    return c.json({ error: "Queue item not found" }, 404);
  }

  if (row.status !== "pending" && row.status !== "failed" && row.status !== "completed") {
    return c.json({ error: "Item must be in pending, failed, or completed state to retry" }, 409);
  }

  // A post or a page is read again, not summarized as a video. Saving one costs no slot.
  if (row.source_type === "tweet" || row.source_type === "web") {
    const post = row as ClipRow;
    const started =
      (await readInFull(post, row.source_type === "web" || Boolean(post.summary_json))) ===
      "started";
    return c.json({ summary: toSummary(started ? nowReading(post) : post) });
  }

  // A map's video never cost a slot, so its first summary doesn't either,
  // however many tries it takes (ADR 0080).
  const fromMap = row.saved_at !== row.created_at && !row.summary_json;
  let counted = !fromMap;

  // Rate limit: failed always costs a slot, completed costs a slot for free users only
  const needsRateLimit =
    !fromMap &&
    (row.status === "failed" || (row.status === "completed" && /* free users pay */ true));

  if (needsRateLimit) {
    const { data: user } = await supabase
      .from("users")
      .select("plan, monthly_limit_bonus")
      .eq("id", userId)
      .single();
    const plan = (user?.plan as "free" | "pro") ?? "free";

    // Pro users can re-summarize completed items for free
    if (row.status === "completed" && plan === "pro") {
      // Skip the rate limit, so a failure has nothing to give back.
      counted = false;
    } else {
      const limit = PLAN_LIMITS[plan] + ((user?.monthly_limit_bonus as number) ?? 0);
      const { data: allowed } = await supabase.rpc("increment_monthly_count", {
        p_user_id: userId,
        p_limit: limit,
      });

      if (!allowed) {
        return c.json(
          { error: "Monthly summary limit reached", code: "RATE_LIMITED", limit, plan },
          429,
        );
      }
    }
  }

  // Fetch user's current language preference so regenerate respects the selected language
  const { data: settingsRow } = await supabase
    .from("user_settings")
    .select("summary_language")
    .eq("user_id", userId)
    .single();
  const summaryLanguage = (settingsRow?.summary_language as string) ?? "en";

  // Reset to pending before re-firing (clear old summary for completed items)
  await supabase
    .from("clips")
    .update({
      status: "pending",
      error_message: null,
      summary_json: null,
      summary_language: summaryLanguage,
    })
    .eq("id", id);

  await jobs.send({
    name: "video/summarize.requested",
    data: {
      summaryId: id,
      videoId: row.youtube_video_id as string,
      videoTitle: (row.video_title as string) ?? "Untitled Video",
      userId,
      counted,
    },
  });

  return c.json({
    summary: toSummary({ ...row, status: "pending", error_message: null, summary_json: null }),
  });
});

// DELETE /:id — Remove a queued item
queueRoutes.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");

  // Verify the item exists and belongs to the user
  const { data: row, error: fetchError } = await supabase
    .from("clips")
    .select("id, status, user_id")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (fetchError || !row) {
    return c.json({ error: "Queue item not found" }, 404);
  }

  // Don't allow deleting items that are currently being processed
  if (row.status === "processing") {
    return c.json({ error: "Cannot delete an item that is currently processing" }, 409);
  }

  if (await giveBackToMap(userId, id)) return c.json({ deleted: true });

  const { error: deleteError } = await supabase
    .from("clips")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);

  if (deleteError) {
    return c.json({ error: "Failed to delete queue item" }, 500);
  }

  return c.json({ deleted: true });
});
