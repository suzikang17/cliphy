import { Hono } from "hono";
import type { InboxResponse, InboxSuggestion } from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { supabase } from "../lib/supabase.js";
import { toSummary } from "../lib/mappers.js";
import { resolveClipImage } from "../lib/storage.js";

/**
 * The Inbox: clips saved and not opened yet, and new things from the
 * owner's sources (weekly digest picks, podcast episodes waiting for a yes)
 * to save or skip. Saving and skipping use the digest and podcast routes.
 */
export const inboxRoutes = new Hono<AppEnv>();
inboxRoutes.use("*", authMiddleware);

const UNREAD_LIMIT = 100;
const SUGGESTION_LIMIT = 30;

inboxRoutes.get("/", async (c) => {
  const userId = c.get("userId");

  const [unread, digestDay, episodes, settings, feeds, youtube] = await Promise.all([
    supabase
      .from("clips")
      .select("*")
      .eq("user_id", userId)
      .is("read_at", null)
      .is("deleted_at", null)
      .is("archived_at", null)
      .neq("status", "failed")
      .order("created_at", { ascending: false })
      .limit(UNREAD_LIMIT),
    supabase
      .from("digest_items")
      .select("digest_date")
      .eq("user_id", userId)
      .order("digest_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("podcast_episodes")
      .select(
        "id, title, audio_url, artwork_url, duration_seconds, published_at, podcast_feeds(title)",
      )
      .eq("user_id", userId)
      .eq("status", "pending_approval")
      .order("published_at", { ascending: false })
      .limit(SUGGESTION_LIMIT),
    supabase.from("user_settings").select("weekly_digest").eq("user_id", userId).maybeSingle(),
    supabase
      .from("podcast_feeds")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_active", true),
  ]);
  if (unread.error) return c.json({ error: unread.error.message }, 500);

  const suggestions: InboxSuggestion[] = [];
  const day = digestDay.data?.digest_date as string | undefined;
  if (day) {
    const { data: picks } = await supabase
      .from("digest_items")
      .select("id, youtube_video_id, video_title, video_channel, published_at, because_clip_id")
      .eq("user_id", userId)
      .eq("digest_date", day)
      .is("dismissed_at", null)
      .is("kept_clip_id", null)
      .order("score", { ascending: false })
      .limit(SUGGESTION_LIMIT);
    const because = [...new Set((picks ?? []).map((p) => p.because_clip_id).filter(Boolean))];
    const titles = new Map<string, string>();
    if (because.length) {
      const { data: clips } = await supabase
        .from("clips")
        .select("id, video_title")
        .eq("user_id", userId)
        .in("id", because as string[]);
      for (const clip of clips ?? []) titles.set(clip.id as string, clip.video_title as string);
    }
    for (const p of picks ?? []) {
      const like = titles.get(p.because_clip_id as string);
      suggestions.push({
        kind: "digest",
        id: p.id as string,
        title: p.video_title as string,
        channel: (p.video_channel as string | null) ?? null,
        url: `https://www.youtube.com/watch?v=${p.youtube_video_id as string}`,
        why: like ? `Like “${like}”` : null,
        publishedAt: (p.published_at as string | null) ?? null,
      });
    }
  }
  for (const e of episodes.data ?? []) {
    const feed = e.podcast_feeds as unknown as { title?: string } | null;
    suggestions.push({
      kind: "episode",
      id: e.id as string,
      title: e.title as string,
      channel: feed?.title ?? null,
      url: e.audio_url as string,
      artworkUrl: (e.artwork_url as string | null) ?? null,
      publishedAt: (e.published_at as string | null) ?? null,
      durationSeconds: (e.duration_seconds as number | null) ?? null,
    });
  }

  const body: InboxResponse = {
    unread: await Promise.all(
      (unread.data ?? []).map((r) => resolveClipImage(toSummary(r as Record<string, unknown>))),
    ),
    suggestions,
    sources: {
      digest: settings.data?.weekly_digest === true,
      podcasts: feeds.count ?? 0,
      youtube: youtube.count ?? 0,
    },
  };
  return c.json(body);
});
