import type { MapPlatform, RedditClipMetadata } from "@cliphy/shared";
import { cut } from "../lib/cut.js";
import { externalIdOf } from "../lib/externalId.js";
import { supabase } from "../lib/supabase.js";
import { transcriptText, type ItemRow, type ScrapedTranscript } from "./map-sources.js";
import { assembleTranscript, MAX_TRANSCRIPT_LENGTH, sanitizeTranscript } from "./transcript.js";

/**
 * What a map finds is stored as clips (ADR 0080): one for each video or post,
 * with no `saved_at`, so it stays out of the Library until she saves it. A
 * clip she already has is linked and left as it is.
 */

export interface MapOwner {
  id: string;
  user_id: string;
  platform: MapPlatform;
  handle: string;
}

/** Items looked up, inserted and linked at once. */
const LINK_BATCH = 200;
/** Transcripts moved at once: each can be 250,000 characters. */
const TEXT_BATCH = 10;

const chunks = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

/** Her clips of these videos or posts, by their own id: a saved one first. */
async function clipsHeld(
  userId: string,
  sourceType: string,
  ids: string[],
): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from("clips")
    .select("id, external_id, saved_at")
    .eq("user_id", userId)
    .eq("source_type", sourceType)
    .in("external_id", ids)
    .is("deleted_at", null)
    .order("saved_at", { ascending: false, nullsFirst: false });
  if (error) throw new Error(`Could not look up clips: ${error.message}`);
  const held = new Map<string, string>();
  for (const r of (data ?? []) as { id: string; external_id: string }[]) {
    if (!held.has(r.external_id)) held.set(r.external_id, r.id);
  }
  return held;
}

/** A new unsaved clip's row, with what the map read. */
function clipOf(
  map: MapOwner,
  row: ItemRow,
  account: { name: string | null; avatarUrl: string | null },
  language: string,
): Record<string, unknown> {
  const base = {
    user_id: map.user_id,
    external_id: row.item_id,
    saved_at: null,
    status: "completed",
    summary_language: language,
    published_at: row.published_at,
  };
  if (map.platform === "youtube") {
    return {
      ...base,
      source_type: "youtube",
      youtube_video_id: row.item_id,
      video_url: `https://www.youtube.com/watch?v=${row.item_id}`,
      video_title: row.title,
      video_channel: account.name,
      video_duration_seconds: row.duration_seconds,
      source_metadata: account.avatarUrl ? { channelAvatarUrl: account.avatarUrl } : null,
    };
  }
  if (map.platform === "reddit") {
    const [, area, place] = /reddit\.com\/(r|user|u)\/([^/]+)/i.exec(row.url) ?? [];
    const meta: RedditClipMetadata = {
      kind: "reddit",
      ...(row.kind === "comment" && { comment: true }),
      siteName: place ? `${area === "r" ? "r" : "u"}/${place}` : "Reddit",
      score: row.likes ?? 0,
    };
    return {
      ...base,
      source_type: "web",
      source_url: row.url,
      video_title: row.title,
      author: map.handle,
      content: row.text || null,
      excerpt: cut(row.text, 200) || null,
      hero_image_url: row.thumbnail_url,
      source_metadata: meta,
    };
  }
  return {
    ...base,
    source_type: "tweet",
    source_url:
      externalIdOf("tweet", row.url) === row.item_id
        ? row.url
        : `https://x.com/${map.handle}/status/${row.item_id}`,
    video_title: account.name ? `${account.name} (@${map.handle})` : `@${map.handle}`,
    author: map.handle,
    content: row.text,
    excerpt: cut(row.text, 200),
    hero_image_url: row.thumbnail_url,
    source_metadata: {
      handle: map.handle,
      ...(account.avatarUrl && { avatarUrl: account.avatarUrl }),
      ...(row.likes != null && { likeCount: row.likes }),
    },
  };
}

/** Link every item to its clip, making an unsaved one where she has none. Item id → clip id. */
export async function linkClips(
  map: MapOwner,
  rows: ItemRow[],
  account: { name: string | null; avatarUrl: string | null },
): Promise<Map<string, string>> {
  const sourceType = { youtube: "youtube", x: "tweet", reddit: "web" }[map.platform];
  const { data: settings } = await supabase
    .from("user_settings")
    .select("summary_language")
    .eq("user_id", map.user_id)
    .maybeSingle();
  const language = (settings?.summary_language as string | undefined) ?? "en";

  const linked = new Map<string, string>();
  for (const batch of chunks(rows, LINK_BATCH)) {
    // A second map building over the same videos may insert one first (23505):
    // then nothing of ours went in, so look again and add what is still missing.
    for (let attempt = 0; ; attempt++) {
      const held = await clipsHeld(
        map.user_id,
        sourceType,
        batch.map((r) => r.item_id),
      );
      for (const [itemId, clipId] of held) linked.set(itemId, clipId);
      const missing = batch.filter((r) => !linked.has(r.item_id));
      if (missing.length === 0) break;
      const { data, error } = await supabase
        .from("clips")
        .insert(missing.map((r) => clipOf(map, r, account, language)))
        .select("id, external_id");
      if (!error) {
        for (const r of (data ?? []) as { id: string; external_id: string }[]) {
          linked.set(r.external_id, r.id);
        }
        break;
      }
      if (error.code !== "23505" || attempt >= 4) {
        throw new Error(`Could not store the map's clips: ${error.message}`);
      }
    }
    // Whole rows: an upsert is checked as an insert first.
    const { error } = await supabase.from("account_map_items").upsert(
      batch.map((r) => ({ ...r, map_id: map.id, clip_id: linked.get(r.item_id) ?? null })),
      { onConflict: "map_id,item_id" },
    );
    if (error) throw new Error(`Could not link the map's clips: ${error.message}`);
  }
  return linked;
}

/** Remove clips no map links any more, unless she saved them. */
export async function dropUnsaved(clipIds: string[]): Promise<void> {
  for (const ids of chunks(clipIds, LINK_BATCH)) {
    const { data, error } = await supabase
      .from("account_map_items")
      .select("clip_id")
      .in("clip_id", ids);
    if (error) throw new Error(`Could not look up linked clips: ${error.message}`);
    const linked = new Set((data ?? []).map((r) => r.clip_id as string));
    const loose = ids.filter((id) => !linked.has(id));
    if (loose.length === 0) continue;
    const { error: deleteError } = await supabase
      .from("clips")
      .delete()
      .in("id", loose)
      .is("saved_at", null);
    if (deleteError) throw new Error(`Could not remove unused clips: ${deleteError.message}`);
  }
}

export interface HeldTranscript {
  text: string;
  /** Null when it was stored before the language was recorded. */
  language: string | null;
}

/** Transcripts already on any clip of these videos, in English or an unrecorded language. */
export async function heldTranscripts(videoIds: string[]): Promise<Map<string, HeldTranscript>> {
  const out = new Map<string, HeldTranscript>();
  if (videoIds.length === 0) return out;
  // Which clips first, then their texts: many people may hold the same video.
  const { data, error } = await supabase
    .from("clips")
    .select("id, youtube_video_id")
    .eq("source_type", "youtube")
    .in("youtube_video_id", videoIds)
    .not("transcript", "is", null)
    .or("transcript_language.is.null,transcript_language.like.en*");
  if (error) throw new Error(`Could not look up transcripts: ${error.message}`);
  const clipOfVideo = new Map(
    ((data ?? []) as { id: string; youtube_video_id: string }[]).map((r) => [
      r.youtube_video_id,
      r.id,
    ]),
  );
  for (const ids of chunks([...clipOfVideo.values()], TEXT_BATCH)) {
    const { data: rows, error: textError } = await supabase
      .from("clips")
      .select("youtube_video_id, transcript, transcript_language")
      .in("id", ids);
    if (textError) throw new Error(`Could not read transcripts: ${textError.message}`);
    for (const r of rows ?? []) {
      if (!r.transcript) continue;
      out.set(r.youtube_video_id as string, {
        text: r.transcript as string,
        language: (r.transcript_language as string | null) ?? null,
      });
    }
  }
  return out;
}

/** Store transcripts on the clips that have none. Nothing else on them changes. */
export async function keepTranscripts(
  clipIds: Map<string, string>,
  transcripts: Map<string, HeldTranscript>,
): Promise<void> {
  const todo = [...transcripts].filter(([itemId]) => clipIds.has(itemId));
  for (const batch of chunks(todo, TEXT_BATCH)) {
    await Promise.all(
      batch.map(async ([itemId, { text, language }]) => {
        const { error } = await supabase
          .from("clips")
          .update({ transcript: text, transcript_language: language })
          .eq("id", clipIds.get(itemId) as string)
          .is("transcript", null);
        if (error) throw new Error(`Could not store a transcript: ${error.message}`);
      }),
    );
  }
}

/** The clips of these that have a transcript. */
export async function withTranscript(clipIds: string[]): Promise<Set<string>> {
  if (clipIds.length === 0) return new Set();
  const { data, error } = await supabase
    .from("clips")
    .select("id")
    .in("id", clipIds)
    .not("transcript", "is", null);
  if (error) throw new Error(`Could not look up transcripts: ${error.message}`);
  return new Set((data ?? []).map((r) => r.id as string));
}

/** Clip id → its transcript. For a few clips at a time. */
export async function transcriptsOf(clipIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (clipIds.length === 0) return out;
  const { data, error } = await supabase.from("clips").select("id, transcript").in("id", clipIds);
  if (error) throw new Error(`Could not read transcripts: ${error.message}`);
  for (const r of data ?? []) if (r.transcript) out.set(r.id as string, r.transcript as string);
  return out;
}

/**
 * The scraper's transcript with [M:SS] marks, as every other clip's has: the
 * summary reads its times from them. The bare text when it sent no usable
 * lines, null when it got none.
 */
export function timedTranscript(t: ScrapedTranscript): string | null {
  const plain = transcriptText(t);
  if (!plain) return null;
  const lines = Array.isArray(t.timestamped) ? t.timestamped : [];
  const usable =
    lines.length > 0 &&
    lines.every((l) => typeof l?.text === "string" && Number.isFinite(Number(l?.start ?? NaN)));
  const timed = usable
    ? assembleTranscript(lines.map((l) => ({ text: l.text, timeMs: Number(l.start) * 1000 })))
    : "";
  return cut(sanitizeTranscript(timed || plain), MAX_TRANSCRIPT_LENGTH);
}
