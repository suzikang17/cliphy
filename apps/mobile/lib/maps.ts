import type {
  AccountMap,
  MapIdea,
  MapItem,
  MapPlatform,
  MapPreview,
  MapScope,
  Summary,
} from "@cliphy/shared";
import { isReddit } from "@cliphy/shared";

/** X paths that are pages of the site, not accounts. */
const X_RESERVED = new Set([
  "home",
  "i",
  "search",
  "explore",
  "intent",
  "share",
  "hashtag",
  "settings",
  "messages",
  "notifications",
  "login",
  "signup",
  "compose",
]);

/** A YouTube channel page's tabs, allowed after the channel. */
const YT_TABS = new Set(["videos", "shorts", "streams", "featured", "about", "playlists"]);

/**
 * Whether what was typed looks like an X account, a Reddit user or a YouTube channel: a URL
 * of the profile or channel, an @handle, a bare handle, or a link to one
 * YouTube video (the server maps its channel). A link to one tweet is not.
 */
export function looksLikeSource(input: string): boolean {
  const s = input.trim();
  if (!s || /\s/.test(s)) return false;
  if (/^@[A-Za-z0-9_.-]{1,30}$/.test(s)) return true;
  if (/^[A-Za-z0-9_]{3,30}$/.test(s)) return true;
  if (/^\/?u\/[A-Za-z0-9_-]{3,20}\/?$/i.test(s)) return true;

  const m = s.match(/^(?:https?:\/\/)?([^/?#]+)(\/[^?#]*)?(?:[?#].*)?$/i);
  if (!m) return false;
  const host = m[1].toLowerCase().replace(/^(www|m|mobile)\./, "");
  const parts = (m[2] ?? "").split("/").filter(Boolean);

  if (host === "x.com" || host === "twitter.com") {
    if (parts.length !== 1) return false;
    const handle = parts[0];
    return /^[A-Za-z0-9_]{1,15}$/.test(handle) && !X_RESERVED.has(handle.toLowerCase());
  }

  if (host === "reddit.com" || host.endsWith(".reddit.com")) {
    const [kind, name, tab, id] = parts;
    if (!/^(u|user)$/i.test(kind ?? "") || !/^[A-Za-z0-9_-]{3,20}$/.test(name ?? "")) return false;
    return !(tab === "comments" && id);
  }

  if (host === "youtu.be") return /^[A-Za-z0-9_-]{11}$/.test(parts[0] ?? "");
  if (host === "youtube.com") {
    if (parts.length === 0) return false;
    // One video: the server maps its channel.
    if (parts[0] === "watch") return /[?&]v=[A-Za-z0-9_-]{11}/.test(s);
    if (
      (parts[0] === "shorts" || parts[0] === "live") &&
      /^[A-Za-z0-9_-]{11}$/.test(parts[1] ?? "")
    )
      return true;
    const [first, second] = parts;
    let rest: string[];
    if (/^@[A-Za-z0-9_.-]{1,100}$/.test(first)) rest = parts.slice(1);
    else if (first === "channel" && second && /^UC[A-Za-z0-9_-]{10,}$/.test(second))
      rest = parts.slice(2);
    else if ((first === "c" || first === "user") && second) rest = parts.slice(2);
    else return false;
    return rest.length === 0 || (rest.length === 1 && YT_TABS.has(rest[0].toLowerCase()));
  }

  return false;
}

/** "video"/"post", or the plural. */
export function itemNoun(platform: MapPlatform, n: number): string {
  if (platform === "reddit") return n === 1 ? "post or comment" : "posts and comments";
  const word = platform === "youtube" ? "video" : "post";
  return n === 1 ? word : `${word}s`;
}

/** "37 videos" / "568 posts". */
export function mapCountLabel(map: Pick<AccountMap, "platform" | "itemCount">): string {
  return `${map.itemCount} ${itemNoun(map.platform, map.itemCount)}`;
}

/** How much of the map an idea takes up, 0 to 1 (the bar under its title). */
export function ideaShare(
  idea: Pick<MapIdea, "itemCount">,
  map: Pick<AccountMap, "itemCount">,
): number {
  if (!map.itemCount || map.itemCount <= 0) return 0;
  return Math.max(0, Math.min(1, idea.itemCount / map.itemCount));
}

/** Done, one way or the other: nothing more to wait for. */
export function mapSettled(map: Pick<AccountMap, "status">): boolean {
  return map.status === "ready" || map.status === "failed";
}

/**
 * Where a map is. The server's own line when it sent one; for a failed map
 * its error (or "Error"); null once it is ready.
 */
export function progressLine(
  map: Pick<AccountMap, "status" | "progress" | "error" | "platform">,
): string | null {
  if (map.status === "ready") return null;
  if (map.status === "failed") return map.error || "Error";
  if (map.progress) return map.progress;
  switch (map.status) {
    case "queued":
      return "Waiting to start";
    case "fetching":
      return `Getting the ${itemNoun(map.platform, 2)}`;
    case "reading":
      return "Reading transcripts";
    case "grouping":
      return "Grouping by idea";
  }
}

/** What the "How much" control is set to. */
export type ScopeChoice =
  | { mode: "latest"; count: number | "all" }
  | { mode: "since"; date: string };

/** A real calendar date written YYYY-MM-DD. */
export function isIsoDate(s: string): boolean {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** The scope to send, or null while a date is not a real date yet. */
export function scopeFromChoice(choice: ScopeChoice): MapScope | null {
  if (choice.mode === "latest") {
    return { mode: "latest", count: choice.count === "all" ? null : choice.count };
  }
  const date = choice.date.trim();
  return isIsoDate(date) ? { mode: "since", since: date } : null;
}

/** "$0.40", "$12". */
export function formatUsd(usd: number): string {
  return usd >= 10 ? `$${Math.round(usd)}` : `$${usd.toFixed(2)}`;
}

/** "About $0.40 and 3 minutes for 100 videos". */
export function estimateLine(est: MapPreview["estimate"], platform: MapPlatform): string {
  const minutes = `${est.minutes} ${est.minutes === 1 ? "minute" : "minutes"}`;
  return `About ${formatUsd(est.usd)} and ${minutes} for ${est.items} ${itemNoun(platform, est.items)}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "today", "yesterday", "Mar 4", or "Mar 4, 2025" in another year. Local time. */
export function shortDate(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return "today";
  if (diff === 1) return "yesterday";
  const base = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

/** "37 videos · mapped today"; an X map leads with its @handle. */
export function mapMetaLine(map: AccountMap, now: Date = new Date()): string {
  const parts = [mapCountLabel(map)];
  if (map.platform === "x") parts.unshift(`@${map.handle.replace(/^@/, "")}`);
  if (map.platform === "reddit") parts.unshift(`u/${map.handle}`);
  const when = shortDate(map.readyAt ?? map.createdAt, now);
  if (map.status === "ready" && when) parts.push(`mapped ${when}`);
  return parts.join(" · ");
}

/** "7.5K", "371K", "1.2M". */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const [div, suffix] = n < 1_000_000 ? [1000, "K"] : [1_000_000, "M"];
  const v = n / div;
  const text = v < 10 ? v.toFixed(1).replace(/\.0$/, "") : String(Math.round(v));
  return `${text}${suffix}`;
}

/** "50 min", "1 h 5 min", "45 s". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** A video: "371K views · 50 min". A post: "7.5K likes · 2026". */
export function itemMeta(item: MapItem): string {
  if (item.kind === "video") {
    return [
      item.views != null ? `${compactCount(item.views)} views` : null,
      item.durationSeconds ? formatDuration(item.durationSeconds) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (item.kind === "post" || item.kind === "comment") {
    const points = item.likes == null ? null : `${compactCount(item.likes)} points`;
    return [points, shortDate(item.publishedAt)].filter(Boolean).join(" · ");
  }
  const year = item.publishedAt ? new Date(item.publishedAt).getFullYear() : NaN;
  return [
    item.likes != null ? `${compactCount(item.likes)} likes` : null,
    Number.isNaN(year) ? null : String(year),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Which of the two a Reddit item is: "Post in r/Pottery", "Comment on “…”". Null for the rest. */
export function itemLabel(item: Pick<MapItem, "kind" | "title" | "url">): string | null {
  if (item.kind === "comment") return item.title;
  if (item.kind !== "post") return null;
  const place = /reddit\.com\/(r\/[^/]+)/i.exec(item.url)?.[1];
  return place ? `Post in ${place}` : "Post";
}

/** The ideas on the thesis, in the map's order, then the off-topic ones. */
export function splitIdeas(ideas: MapIdea[]): { main: MapIdea[]; aside: MapIdea[] } {
  return { main: ideas.filter((i) => !i.aside), aside: ideas.filter((i) => i.aside) };
}

/** The startWith items, in the idea's order, each with why; ones not sent are left out. */
export function startWithItems(
  idea: Pick<MapIdea, "startWith">,
  items: MapItem[],
): { item: MapItem; why: string }[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return idea.startWith.flatMap((s) => {
    const item = byId.get(s.id);
    return item ? [{ item, why: s.why }] : [];
  });
}

/** "CK" for Chris Koerner; the handle's first letters with no name. */
export function initials(name: string | null, handle: string): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return handle.replace(/^@/, "").slice(0, 2).toUpperCase() || "?";
}

const AVATAR_COLORS = ["#f6c453", "#9fd3c7", "#d5b8f0", "#f3dfc1", "#bcd3c8", "#c9bfd6"];

/** A steady colour for an initials circle. */
export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** A failure the server gave because the feature needs Pro (HTTP 402). */
export function needsPro(err: unknown): boolean {
  const e = err as { name?: string; status?: number } | null;
  return e?.name === "ProRequiredError" || e?.status === 402;
}

/**
 * What to map from a saved clip, and the button's words: a post on X maps
 * its author ("@handle", kept in the clip's metadata); a YouTube video maps
 * its channel (the server looks the channel up from the video's link).
 */
export function mapSourceOf(clip: {
  sourceType: string;
  sourceMetadata?: Record<string, unknown>;
  videoId?: string;
  videoChannel?: string;
  sourceUrl?: string;
  author?: string;
}): { source: string; label: string } | null {
  if (clip.sourceType === "tweet") {
    const handle = clip.sourceMetadata?.handle;
    if (typeof handle !== "string") return null;
    const clean = handle.replace(/^@/, "").trim();
    if (!/^[A-Za-z0-9_]{1,15}$/.test(clean)) return null;
    return { source: `@${clean}`, label: `Map @${clean}` };
  }
  if (isReddit(clip as Summary) && /^[A-Za-z0-9_-]{3,20}$/.test(clip.author ?? "")) {
    return { source: `u/${clip.author}`, label: `Map u/${clip.author}` };
  }
  if (clip.sourceType === "youtube" && clip.videoId && /^[A-Za-z0-9_-]{11}$/.test(clip.videoId)) {
    return {
      source: `https://www.youtube.com/watch?v=${clip.videoId}`,
      label: clip.videoChannel ? `Map ${clip.videoChannel}` : "Map this channel",
    };
  }
  return null;
}

/** What the start-a-map sheet is filled in with to map the same account again. */
export function mapAgainSource(map: Pick<AccountMap, "platform" | "handle" | "url">): string {
  if (map.platform === "reddit") return `u/${map.handle}`;
  return map.platform === "x" ? `@${map.handle}` : map.url;
}
