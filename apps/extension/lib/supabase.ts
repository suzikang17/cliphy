import type { Summary } from "@cliphy/shared";
import { leftLibrary } from "./liveClips";
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

let client: SupabaseClient | null = null;
let channel: RealtimeChannel | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return client;
}

/** Map a DB row (snake_case) from a Realtime payload to a Summary (camelCase).
 * Mirrors the server's toClip so web/tweet/image/note clips keep their real
 * sourceType, hero image, and generic fields (not coerced to youtube). */
export function toSummary(row: Record<string, unknown>): Summary {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    sourceType: (row.source_type as Summary["sourceType"]) ?? "youtube",
    sourceUrl: (row.source_url as string) ?? undefined,
    content: (row.content as string) ?? undefined,
    author: (row.author as string) ?? undefined,
    publishedAt: (row.published_at as string) ?? undefined,
    sourceMetadata: (row.source_metadata as Record<string, unknown>) ?? undefined,
    category: (row.category as Summary["category"]) ?? undefined,
    heroImageUrl: (row.hero_image_url as string) ?? undefined,
    excerpt: (row.excerpt as string) ?? undefined,
    videoId: (row.youtube_video_id as string) ?? undefined,
    videoTitle: (row.video_title as string) ?? undefined,
    videoUrl: (row.video_url as string) ?? undefined,
    videoChannel: (row.video_channel as string) ?? undefined,
    videoDurationSeconds: (row.video_duration_seconds as number) ?? undefined,
    status: row.status as Summary["status"],
    summaryJson: (row.summary_json as Summary["summaryJson"]) ?? undefined,
    errorMessage: (row.error_message as string) ?? undefined,
    tags: (row.tags as string[]) ?? [],
    enrichmentTier: (row.enrichment_tier as Summary["enrichmentTier"]) ?? "full",
    deletedAt: (row.deleted_at as string) ?? undefined,
    // The day it was saved, as the server answers it.
    createdAt: ((row.saved_at as string | null) ?? row.created_at) as string,
    updatedAt: row.updated_at as string,
  };
}

export function startRealtimeSubscription(
  userId: string,
  { onChange, onGone }: { onChange: (summary: Summary) => void; onGone?: (id: string) => void },
  accessToken?: string,
): void {
  stopRealtimeSubscription();

  const supabase = getSupabaseClient();
  if (accessToken) {
    supabase.realtime.setAuth(accessToken);
  }
  const filter = `user_id=eq.${userId}`;
  const receive = (payload: { new: Record<string, unknown> }) => {
    if (leftLibrary(payload.new)) onGone?.(payload.new.id as string);
    else onChange(toSummary(payload.new));
  };
  channel = supabase
    .channel("summaries-changes")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "clips", filter }, receive)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "clips", filter }, receive)
    .subscribe();
}

export function stopRealtimeSubscription(): void {
  if (channel) {
    const supabase = getSupabaseClient();
    supabase.removeChannel(channel);
    channel = null;
  }
}
