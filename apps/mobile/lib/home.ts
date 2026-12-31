import type {
  AccountMap,
  ClipCategory,
  LibraryTopic,
  MapIdea,
  SourceType,
  Summary,
} from "@cliphy/shared";
import { looksLikeSource } from "./maps";
import { clipThumb } from "./topics";

// What Home, All clips and Search work out on the phone.

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Today, This week (the last seven days), the rest of this month, then a month at a time. */
export function clipGroups(
  clips: Summary[],
  now: Date = new Date(),
): { title: string; clips: Summary[] }[] {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const groups: { title: string; clips: Summary[] }[] = [];
  for (const clip of clips) {
    const at = new Date(clip.savedAt ?? clip.createdAt);
    const days = Math.round((day(now) - day(at)) / 86_400_000);
    const month = MONTHS[at.getMonth()];
    const title =
      days <= 0
        ? "Today"
        : days < 7
          ? "This week"
          : at.getFullYear() !== now.getFullYear()
            ? `${month} ${at.getFullYear()}`
            : at.getMonth() === now.getMonth()
              ? `Earlier in ${month}`
              : month;
    const last = groups[groups.length - 1];
    if (last?.title === title) last.clips.push(clip);
    else groups.push({ title, clips: [clip] });
  }
  return groups;
}

export type ClipFilter =
  | "all"
  | "unread"
  | "youtube"
  | "x"
  | "reddit"
  | "articles"
  | "podcasts"
  | ClipCategory;

export interface ClipQuery {
  /** "reddit": its threads, which are web clips. */
  source?: SourceType | "reddit";
  unread?: true;
  category?: ClipCategory;
}

const SOURCE: Partial<Record<ClipFilter, SourceType | "reddit">> = {
  youtube: "youtube",
  x: "tweet",
  reddit: "reddit",
  articles: "web",
  podcasts: "podcast",
};

/** What a filter asks the server for. */
export function clipQuery(filter: ClipFilter): ClipQuery {
  switch (filter) {
    case "all":
      return {};
    case "unread":
      return { unread: true };
    case "idea":
    case "reading":
    case "design":
    case "reference":
      return { category: filter };
    default:
      return { source: SOURCE[filter] };
  }
}

/** A list row's picture: the clip's own, else a post's first photo, else its author's face. */
export function rowPicture(clip: Summary): string | null {
  const meta = clip.sourceMetadata as
    | { media?: { url?: unknown }[]; avatarUrl?: unknown }
    | undefined;
  const photo = Array.isArray(meta?.media) ? meta.media[0]?.url : null;
  const web = (u: unknown) => (typeof u === "string" && /^https?:/.test(u) ? u : null);
  return clipThumb(clip) ?? web(photo) ?? web(meta?.avatarUrl);
}

interface Size {
  width: number;
  height: number;
}

/** Whether filling the frame would cut off no more than a sliver (an eighth) of a picture. */
export function fillsFrame(picture: Size, frame: Size): boolean {
  if (!picture.width || !picture.height) return false;
  const off = picture.width / picture.height / (frame.width / frame.height);
  return Math.min(off, 1 / off) >= 7 / 8;
}

function words(query: string): string[] {
  return query.toLowerCase().replace(/@/g, "").split(/\s+/).filter(Boolean);
}

const hasAll = (text: string, wanted: string[]) => {
  const t = text.toLowerCase();
  return wanted.every((w) => t.includes(w));
};

export interface IdeaHit {
  map: AccountMap;
  /** Null: the creator matched, not one of their ideas. */
  idea: MapIdea | null;
}

/** Creators whose name matches, and ideas whose words do. */
export function findIdeas(maps: AccountMap[], query: string): IdeaHit[] {
  const wanted = words(query);
  if (!wanted.length) return [];
  return maps.flatMap((map): IdeaHit[] => {
    if (hasAll(`${map.name ?? ""} ${map.handle}`, wanted)) return [{ map, idea: null }];
    return map.ideas
      .filter((i) => hasAll([i.title, i.point, ...i.mainPoints].join(" "), wanted))
      .map((idea) => ({ map, idea }));
  });
}

export function findTopics(topics: LibraryTopic[], query: string): LibraryTopic[] {
  const wanted = words(query);
  if (!wanted.length) return [];
  return topics.filter((t) => hasAll(`${t.title} ${t.summary ?? ""}`, wanted));
}

/** One map per account (newest first in, newest first out): a finished one over one still running. */
export function oneEach(maps: AccountMap[]): AccountMap[] {
  const best = new Map<string, AccountMap>();
  for (const map of maps) {
    const key = `${map.platform}:${map.handle.toLowerCase()}`;
    const kept = best.get(key);
    if (!kept || (kept.status !== "ready" && map.status === "ready")) best.set(key, map);
  }
  return [...best.values()];
}

/** What was typed, when it is a link to save or an account to map; null for words. */
export function pastedLink(text: string): { url: string | null; creator: string | null } | null {
  const s = text.trim();
  if (/^(?:@[A-Za-z0-9_.-]{1,30}|u\/[A-Za-z0-9_-]{3,20})$/.test(s))
    return { url: null, creator: s };
  if (!/^https?:\/\/\S+\.\S+$/i.test(s)) return null;
  return { url: s, creator: looksLikeSource(s) ? s : null };
}

/** Whether the bottom bar is small: going down shrinks it, going up or being at the top grows it. */
export function nextCompact(compact: boolean, y: number, before: number): boolean {
  if (y < 40) return false;
  if (Math.abs(y - before) < 6) return compact;
  return y > before;
}

const RECENT_MAX = 6;

export function addRecent(recent: string[], query: string): string[] {
  const q = query.trim();
  if (!q) return recent;
  return [q, ...recent.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX);
}
