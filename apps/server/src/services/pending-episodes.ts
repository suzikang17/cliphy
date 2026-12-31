import type { InboxSuggestion } from "@cliphy/shared";
import { supabase } from "../lib/supabase.js";

/** Podcast episodes waiting for a yes, newest first. */
export async function pendingEpisodes(userId: string, limit = 30): Promise<InboxSuggestion[]> {
  const { data } = await supabase
    .from("podcast_episodes")
    .select(
      "id, title, audio_url, artwork_url, duration_seconds, published_at, podcast_feeds(title)",
    )
    .eq("user_id", userId)
    .eq("status", "pending_approval")
    .order("published_at", { ascending: false })
    .limit(limit);
  return (data ?? []).map((e) => ({
    kind: "episode",
    id: e.id as string,
    title: e.title as string,
    channel: (e.podcast_feeds as unknown as { title?: string } | null)?.title ?? null,
    url: e.audio_url as string,
    artworkUrl: (e.artwork_url as string | null) ?? null,
    publishedAt: (e.published_at as string | null) ?? null,
    durationSeconds: (e.duration_seconds as number | null) ?? null,
  }));
}
