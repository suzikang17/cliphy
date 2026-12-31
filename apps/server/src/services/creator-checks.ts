/**
 * Checking a followed creator for new posts (ADR 0083): when one is due, how
 * far back to look, and which videos of a channel's feed are new.
 */
import { CREATOR_CHECKS, type CreatorChecks } from "@cliphy/shared";
import { supabase } from "../lib/supabase.js";
import { titleKey, type ItemRow } from "./map-sources.js";
import type { YouTubeVideoPreview } from "./youtube.js";

const HOUR = 3_600_000;
/** A little under a day and a week: the job runs once a morning, and a check ends minutes after it. */
const WAIT_HOURS = { daily: 20, weekly: 7 * 24 - 4 } as const;

export function isDue(checks: CreatorChecks, lastRead: string | null, now = Date.now()): boolean {
  if (checks === "off") return false;
  if (!lastRead) return true;
  return now - Date.parse(lastRead) >= WAIT_HOURS[checks] * HOUR;
}

export function asChecks(value: unknown): CreatorChecks {
  return CREATOR_CHECKS.includes(value as CreatorChecks) ? (value as CreatorChecks) : "daily";
}

/** How often this person's creators are checked: daily until they say otherwise. */
export async function checksOf(userId: string): Promise<CreatorChecks> {
  const { data } = await supabase
    .from("user_settings")
    .select("creator_checks")
    .eq("user_id", userId)
    .maybeSingle();
  return asChecks((data as { creator_checks?: unknown } | null)?.creator_checks);
}

/** A day before the last read: what overlaps is already held, and nothing falls between. */
export function checkSince(map: { checked_at: string | null; ready_at: string | null }): string {
  const last = Date.parse(map.checked_at ?? map.ready_at ?? "") || Date.now();
  return new Date(last - 24 * HOUR).toISOString();
}

/** The feed's full videos since then that the map doesn't hold, re-uploads included. */
export function newVideos(
  feed: Pick<YouTubeVideoPreview, "videoId" | "title" | "publishedAt" | "isShort">[],
  held: { since: string; ids: Set<string>; titles: string[] },
): ItemRow[] {
  const titles = new Set(held.titles.map(titleKey).filter(Boolean));
  const rows: ItemRow[] = [];
  for (const v of feed) {
    const at = Date.parse(v.publishedAt);
    if (v.isShort || held.ids.has(v.videoId) || !(at >= Date.parse(held.since))) continue;
    const key = titleKey(v.title);
    if (key && titles.has(key)) continue;
    titles.add(key);
    rows.push({
      item_id: v.videoId,
      kind: "video",
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
      title: v.title,
      text: "",
      published_at: new Date(at).toISOString(),
      likes: null,
      views: null,
      duration_seconds: null,
      thumbnail_url: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
      has_transcript: null,
    });
  }
  return rows;
}
