import type { LibraryTopic, MapPlatform, WeekRecap } from "@cliphy/shared";
import { cut } from "../lib/cut.js";
import { libraryClips } from "../lib/library.js";
import { logger } from "../lib/logger.js";
import { supabase } from "../lib/supabase.js";
import { TOPIC_CLIP_COLUMNS, clipInput, type TopicClipRow } from "./clip-input.js";
import { OPEN_FIRST, weekWords, type WeekItem } from "./week-words.js";

// "Your week" (ADR 0082): the past seven days of one person's library. Topics
// and creators are counted; only the opening words and the unread picks are
// written by Claude, and the page stands without them.

const log = logger.child({ service: "recap" });

const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
/** Unread clips older than this are not brought up again. */
const UNREAD_DAYS = 30;
const MAX_TOPICS = 5;
const MAX_CREATORS = 10;
/** Clips read for the opening words, from each of the two lists. */
const MAX_CLIPS = 80;

interface ClipRow extends TopicClipRow {
  read_at: string | null;
}

interface MapRow {
  id: string;
  platform: MapPlatform;
  handle: string;
  name: string | null;
  avatar_url: string | null;
  thesis: string | null;
}

export interface Week {
  weekStart: string;
  weekEnd: string;
  saved: number;
  topics: WeekRecap["topics"];
  creators: WeekRecap["creators"];
  items: WeekItem[];
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The topics this week's clips went into, the most first. */
export function grownTopics(topics: LibraryTopic[], saved: Set<string>): WeekRecap["topics"] {
  return topics
    .map((t) => ({
      key: t.key,
      title: t.title,
      count: t.clipIds.filter((id) => saved.has(id)).length,
    }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_TOPICS);
}

/** A thesis, down to its first sentence. */
export function firstSentence(text: string | null): string {
  const whole = text?.trim() ?? "";
  return cut(/^.*?[.!?](?=\s+[A-Z"“'‘])/s.exec(whole)?.[0] ?? whole, 220);
}

function creatorsOf(rows: MapRow[]): WeekRecap["creators"] {
  // Mapped twice in a week is one creator: the newest map.
  const seen = new Set<string>();
  return rows
    .filter((m) => {
      const key = `${m.platform}:${m.handle.toLowerCase()}`;
      return seen.has(key) ? false : seen.add(key);
    })
    .slice(0, MAX_CREATORS)
    .map((m) => ({
      mapId: m.id,
      platform: m.platform,
      handle: m.handle,
      name: m.name,
      avatarUrl: m.avatar_url,
      idea: firstSentence(m.thesis),
    }));
}

/** Whether anything was saved since the topics were last grouped. */
export async function topicsAreBehind(userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("library_topics")
    .select("refreshed_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data?.refreshed_at) return true;
  const { data: newer } = await libraryClips("id")
    .eq("user_id", userId)
    .eq("status", "completed")
    .is("deleted_at", null)
    .gt("saved_at", data.refreshed_at as string)
    .limit(1);
  return (newer ?? []).length > 0;
}

export async function gatherWeek(userId: string, now = Date.now()): Promise<Week> {
  const since = new Date(now - WEEK_DAYS * DAY_MS).toISOString();
  const columns = `${TOPIC_CLIP_COLUMNS},read_at` as const;
  const mine = () =>
    libraryClips(columns)
      .eq("user_id", userId)
      .eq("status", "completed")
      .is("deleted_at", null)
      .order("saved_at", { ascending: false })
      .limit(MAX_CLIPS);
  const [touched, waiting, savedIds, topics, maps] = await Promise.all([
    mine().or(`saved_at.gte.${since},read_at.gte.${since}`),
    mine()
      .is("read_at", null)
      .is("archived_at", null)
      .gte("saved_at", new Date(now - UNREAD_DAYS * DAY_MS).toISOString()),
    libraryClips("id")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("saved_at", since)
      .limit(1000),
    supabase.from("library_topics").select("topics").eq("user_id", userId).maybeSingle(),
    supabase
      .from("account_maps")
      .select("id,platform,handle,name,avatar_url,thesis")
      .eq("user_id", userId)
      .eq("status", "ready")
      .gte("created_at", since)
      .order("created_at", { ascending: false }),
  ]);
  for (const r of [touched, waiting, savedIds, topics, maps])
    if (r.error) throw new Error(`Could not read the week: ${r.error.message}`);

  const rows = new Map<string, ClipRow>();
  const unread = new Set<string>();
  for (const r of (waiting.data ?? []) as ClipRow[]) unread.add(r.id);
  for (const r of [...(touched.data ?? []), ...(waiting.data ?? [])] as ClipRow[])
    rows.set(r.id, r);
  const saved = new Set((savedIds.data ?? []).map((r) => (r as { id: string }).id));

  return {
    weekStart: dayOf(now - WEEK_DAYS * DAY_MS),
    weekEnd: dayOf(now),
    saved: saved.size,
    topics: grownTopics((topics.data?.topics as LibraryTopic[] | undefined) ?? [], saved),
    creators: creatorsOf((maps.data ?? []) as MapRow[]),
    items: [...rows.values()].map((r) => {
      const { kind, title, author, text } = clipInput(r, 0);
      return {
        id: r.id,
        kind,
        title,
        author: author ?? null,
        text: text.slice(0, 400),
        saved: saved.has(r.id),
        opened: !!r.read_at && r.read_at >= since,
        unread: unread.has(r.id),
      };
    }),
  };
}

export async function writeRecap(week: Week): Promise<WeekRecap> {
  const { items, ...counted } = week;
  let words = {
    intro: "",
    openFirst: items
      .filter((i) => i.unread)
      .slice(0, OPEN_FIRST)
      .map((i) => ({ id: i.id, why: "" })),
  };
  if (items.length) {
    try {
      words = await weekWords(items);
    } catch (err) {
      log.warn("No words for the week", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return {
    ...counted,
    intro: words.intro,
    openFirst: words.openFirst.map((o) => ({ clipId: o.id, why: o.why })),
  };
}

export async function storeRecap(userId: string, recap: WeekRecap): Promise<void> {
  const { error } = await supabase
    .from("weekly_recaps")
    .upsert(
      { user_id: userId, week_end: recap.weekEnd, recap },
      { onConflict: "user_id,week_end" },
    );
  if (error) throw new Error(`Could not store the recap: ${error.message}`);
}

const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");

/** The notification's line, or null when there is nothing to look at. */
export function recapLine(recap: WeekRecap, videos: number): string | null {
  const parts = [
    count(recap.saved, "clip saved", "clips saved"),
    count(recap.creators.length, "creator added", "creators added"),
    count(videos, "new video for you", "new videos for you"),
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return (
    count(recap.openFirst.length, "unread clip worth opening", "unread clips worth opening") || null
  );
}
