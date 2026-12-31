import { MAX_SUBSCRIPTIONS_PER_USER, PLAN_LIMITS } from "@cliphy/shared";
import { jobs } from "../lib/jobs.js";
import { logger } from "../lib/logger.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { promote } from "./save-clip.js";
import {
  fetchChannelVideos,
  fetchLikedVideos,
  fetchMyPlaylists,
  fetchPlaylistVideos,
} from "./youtube.js";

const log = logger.child({ fn: "subscriptions" });

export async function snapshotSeenVideos(
  subscriptionId: string,
  videoIds: string[],
): Promise<void> {
  if (videoIds.length === 0) return;
  await supabase.from("subscription_seen_videos").insert(
    videoIds.map((youtube_video_id) => ({
      subscription_id: subscriptionId,
      youtube_video_id,
    })),
  );
}

export async function refreshGoogleTokenIfNeeded(userId: string): Promise<string | null> {
  const { data: tokenRow } = await supabase
    .from("user_google_tokens")
    .select("access_token, refresh_token, expires_at")
    .eq("user_id", userId)
    .single();

  if (!tokenRow) return null;

  const expiresAt = new Date(tokenRow.expires_at as string).getTime();
  if (Date.now() < expiresAt - 60_000) return tokenRow.access_token as string;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokenRow.refresh_token as string,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    log.warn("Google token refresh failed", { userId, status: res.status, error: body?.error });
    // invalid_grant: Google no longer honours this connection (revoked, or
    // expired — a consent screen left in "Testing" expires it after 7 days).
    // Retrying cannot help, so drop it; the app then offers Connect again.
    if (body?.error === "invalid_grant") await dropGoogleConnection(userId);
    return null;
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  const newExpiresAt = new Date(Date.now() + data.expires_in * 1000).toISOString();

  await supabase
    .from("user_google_tokens")
    .update({ access_token: data.access_token, expires_at: newExpiresAt })
    .eq("user_id", userId);

  return data.access_token;
}

const GOOGLE_TYPES = ["watch_later", "liked"];

/** Forget a Google connection and pause what depends on it. */
export async function dropGoogleConnection(userId: string): Promise<void> {
  await supabase.from("user_google_tokens").delete().eq("user_id", userId);
  await supabase
    .from("subscriptions")
    .update({ is_active: false })
    .eq("user_id", userId)
    .in("type", GOOGLE_TYPES);
  log.warn("Dropped a dead Google connection", { userId });
}

/**
 * After Google is connected again: turn the liked-videos pull back on. What
 * was liked while it was off is marked seen, so it resumes with new likes
 * only, as it promised when it was first turned on.
 */
export async function resumeGoogleSubscriptions(
  userId: string,
  accessToken: string,
): Promise<number> {
  const { data: rows } = await supabase
    .from("subscriptions")
    .select("id")
    .eq("user_id", userId)
    .eq("type", "liked")
    .eq("is_active", false);
  const paused = (rows ?? []) as { id: string }[];
  if (paused.length === 0) return 0;

  let liked: { videoId: string }[];
  try {
    liked = await fetchLikedVideos(accessToken);
  } catch (err) {
    // Leave it paused: resuming blind would queue every like made meanwhile.
    log.warn("Could not read likes to resume", {
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }

  for (const sub of paused) {
    const ids = liked.map((v) => v.videoId);
    const { data: seenRows } = await supabase
      .from("subscription_seen_videos")
      .select("youtube_video_id")
      .eq("subscription_id", sub.id)
      .in("youtube_video_id", ids);
    const seen = new Set((seenRows ?? []).map((r) => r.youtube_video_id as string));
    await snapshotSeenVideos(
      sub.id,
      ids.filter((id) => !seen.has(id)),
    );
    await supabase.from("subscriptions").update({ is_active: true }).eq("id", sub.id);
  }
  return paused.length;
}

const CLIPHY_PLAYLIST_PATTERN = /cliphy/i;

/**
 * Auto-subscribe the user's own playlists whose title contains "cliphy".
 * Runs on Google connect and every poll cycle. Respects the
 * auto_discover_playlists setting, Pro gating, and the subscription cap.
 * Returns the number of subscriptions created.
 */
export async function discoverCliphyPlaylists(userId: string): Promise<number> {
  const { data: settingsRow } = await supabase
    .from("user_settings")
    .select("auto_discover_playlists")
    .eq("user_id", userId)
    .maybeSingle();
  if (settingsRow?.auto_discover_playlists === false) return 0;

  // Same Pro gate as manual subscription creation
  const { data: userRow } = await supabase.from("users").select("plan").eq("id", userId).single();
  if (userRow?.plan !== "pro") return 0;

  const accessToken = await refreshGoogleTokenIfNeeded(userId);
  if (!accessToken) return 0;

  let playlists;
  try {
    playlists = await fetchMyPlaylists(accessToken);
  } catch (err) {
    log.warn("Playlist discovery fetch failed", {
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }

  const matches = playlists.filter((p) => CLIPHY_PLAYLIST_PATTERN.test(p.title));
  if (matches.length === 0) return 0;

  const { data: existingRows } = await supabase
    .from("subscriptions")
    .select("source_id")
    .eq("user_id", userId)
    .eq("type", "playlist");
  const existing = new Set((existingRows ?? []).map((r) => r.source_id as string));

  const { count } = await supabase
    .from("subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  let slots = MAX_SUBSCRIPTIONS_PER_USER - (count ?? 0);

  let created = 0;
  for (const playlist of matches) {
    if (existing.has(playlist.playlistId) || slots <= 0) continue;

    const { data: row, error } = await supabase
      .from("subscriptions")
      .insert({
        user_id: userId,
        type: "playlist",
        source_id: playlist.playlistId,
        source_name: playlist.title,
        source_url: `https://www.youtube.com/playlist?list=${playlist.playlistId}`,
        is_active: true,
      })
      .select("id")
      .single();

    if (error || !row) continue;
    slots--;
    created++;

    // Snapshot existing videos so only future saves get queued
    try {
      const videos = await fetchPlaylistVideos(playlist.playlistId, accessToken);
      await snapshotSeenVideos(
        row.id as string,
        videos.map((v) => v.videoId),
      );
    } catch {
      // Non-fatal: worst case a few old videos get queued on first poll
    }

    log.info("Auto-discovered Cliphy playlist", { userId, playlistId: playlist.playlistId });
  }

  return created;
}

export async function pollAndQueueSubscription(subscriptionId: string): Promise<void> {
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("*, users!inner(plan, monthly_limit_bonus)")
    .eq("id", subscriptionId)
    .single();

  if (!sub || !sub.is_active) return;

  const userId = sub.user_id as string;
  const type = sub.type as string;

  // liked and watch_later require a Google token; playlists use one when
  // available so private playlists work (falls back to the public API key)
  const needsToken = type === "watch_later" || type === "liked";
  let accessToken: string | null = null;
  if (needsToken || type === "playlist") {
    accessToken = await refreshGoogleTokenIfNeeded(userId);
    // No token: either the connection is dead (already dropped, and this
    // paused, by the refresh) or Google was briefly unreachable. Either way
    // there is nothing to do now; a passing failure is retried next cycle.
    if (needsToken && !accessToken) return;
  }

  let videos;
  try {
    if (type === "channel") {
      videos = await fetchChannelVideos(sub.source_id as string);
    } else if (type === "liked") {
      videos = await fetchLikedVideos(accessToken as string);
    } else {
      const playlistId = type === "watch_later" ? "WL" : (sub.source_id as string);
      videos = await fetchPlaylistVideos(playlistId, accessToken ?? undefined);
    }
  } catch (err) {
    log.error(
      "Failed to fetch videos from YouTube",
      err instanceof Error ? err : new Error(String(err)),
      { subscriptionId },
    );
    throw err;
  }

  if (videos.length === 0) {
    await supabase
      .from("subscriptions")
      .update({ last_checked_at: new Date().toISOString() })
      .eq("id", subscriptionId);
    return;
  }

  const videoIds = videos.map((v) => v.videoId);
  const { data: seenRows } = await supabase
    .from("subscription_seen_videos")
    .select("youtube_video_id")
    .eq("subscription_id", subscriptionId)
    .in("youtube_video_id", videoIds);

  const seenSet = new Set((seenRows ?? []).map((r) => r.youtube_video_id as string));
  const newVideos = videos.filter((v) => !seenSet.has(v.videoId));

  if (newVideos.length > 0) {
    // Mark all new videos as seen upfront — prevents retry-spam on rate limit
    await supabase.from("subscription_seen_videos").insert(
      newVideos.map((v) => ({
        subscription_id: subscriptionId,
        youtube_video_id: v.videoId,
      })),
    );
  }

  const { data: settingsRow } = await supabase
    .from("user_settings")
    .select("summary_language")
    .eq("user_id", userId)
    .single();
  const summaryLanguage = (settingsRow?.summary_language as string) ?? "en";

  const subUser = (sub as Record<string, unknown>).users as {
    plan: string;
    monthly_limit_bonus?: number;
  } | null;
  const plan = subUser?.plan;
  const limit =
    PLAN_LIMITS[(plan as "free" | "pro") ?? "free"] + (subUser?.monthly_limit_bonus ?? 0);
  let skippedThisRun = 0;

  for (const video of newVideos) {
    // A map already holds it: saved without a count, at the limit too.
    try {
      if (await promote(userId, "youtube", video.videoId)) continue;
    } catch (err) {
      // They are all marked seen: one that fails must not lose the rest.
      log.warn("Could not save a map's video", {
        videoId: video.videoId,
        error: (err as Error).message,
      });
      continue;
    }

    const { data: allowed } = await supabase.rpc("increment_monthly_count", {
      p_user_id: userId,
      p_limit: limit,
    });

    if (!allowed) {
      skippedThisRun++;
      continue;
    }

    const { data: existing } = await libraryClips("id")
      .eq("user_id", userId)
      .eq("youtube_video_id", video.videoId)
      .neq("status", "failed")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();

    if (existing) {
      await supabase.rpc("decrement_monthly_count", { p_user_id: userId });
      continue;
    }

    const { data: row, error: insertError } = await supabase
      .from("clips")
      .insert({
        user_id: userId,
        youtube_video_id: video.videoId,
        video_title: video.title,
        video_channel: video.channelTitle ?? null,
        video_url: `https://www.youtube.com/watch?v=${video.videoId}`,
        summary_language: summaryLanguage,
        status: "pending",
      })
      .select("id")
      .single();

    if (insertError || !row) {
      await supabase.rpc("decrement_monthly_count", { p_user_id: userId });
      continue;
    }

    await jobs.send({
      name: "video/summarize.requested",
      data: {
        summaryId: row.id as string,
        videoId: video.videoId,
        videoTitle: video.title,
      },
    });

    log.info("Auto-queued video", { subscriptionId, videoId: video.videoId, userId });
  }

  const now = new Date().toISOString();
  if (skippedThisRun > 0) {
    await supabase
      .from("subscriptions")
      .update({
        last_checked_at: now,
        skipped_count: (sub.skipped_count as number) + skippedThisRun,
        last_skipped_at: now,
      })
      .eq("id", subscriptionId);
    log.info("Skipped videos due to rate limit", { subscriptionId, skippedThisRun });
  } else {
    await supabase.from("subscriptions").update({ last_checked_at: now }).eq("id", subscriptionId);
  }
}
