/**
 * Where a map's posts and videos come from (ADR 0078): which account a
 * pasted link names, what starting a map would cost, and turning what the
 * scrapers return into map items.
 */
import type { MapItem, MapPlatform, MapPreview, MapScope } from "@cliphy/shared";
import { MAP_MAX_ITEMS } from "@cliphy/shared";

export interface MapSource {
  platform: MapPlatform;
  /** X: the handle without @. YouTube: "@handle", or a channel id (UC…). Reddit: the name without u/. */
  handle: string;
  url: string;
}

const X_HOSTS = /^(?:www\.|mobile\.)?(?:x|twitter)\.com$/i;
const YT_HOSTS = /^(?:www\.|m\.)?youtube\.com$/i;
const REDDIT_HOSTS = /^(?:[a-z0-9-]+\.)?reddit\.com$/i;
const REDDIT_NAME = /^[A-Za-z0-9_-]{3,20}$/;
const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const YT_HANDLE = /^[A-Za-z0-9._-]{3,30}$/;
const X_RESERVED = new Set([
  "home",
  "explore",
  "search",
  "i",
  "settings",
  "messages",
  "notifications",
  "intent",
  "share",
  "hashtag",
]);

/** The video id in a YouTube video link (watch, youtu.be, shorts, live), or null. */
export function videoIdOf(input: string): string | null {
  let url: URL;
  try {
    const raw = input.trim();
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const id = /^(?:www\.)?youtu\.be$/i.test(url.hostname)
    ? url.pathname.split("/")[1]
    : YT_HOSTS.test(url.hostname)
      ? url.pathname === "/watch"
        ? url.searchParams.get("v")
        : /^\/(?:shorts|live)\/([^/]+)/.exec(url.pathname)?.[1]
      : null;
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/**
 * Like parseSource, and a link to one YouTube video names its channel:
 * YouTube's oEmbed answer carries the channel's link (no key, no bot check).
 */
export async function resolveSource(
  input: string,
  fetcher: typeof fetch = fetch,
): Promise<MapSource | null> {
  const direct = parseSource(input);
  if (direct) return direct;
  const id = videoIdOf(input);
  if (!id) return null;
  try {
    const res = await fetcher(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { author_url?: unknown };
    return typeof body.author_url === "string" ? parseSource(body.author_url) : null;
  } catch {
    return null;
  }
}

/** The account a pasted link or handle names, or null for anything else (a single post, a video, a search). */
export function parseSource(input: string): MapSource | null {
  const raw = input.trim();
  if (!raw) return null;

  const user = /^\/?u\/([^/]+)\/?$/i.exec(raw)?.[1];
  if (user) return REDDIT_NAME.test(user) ? redditSource(user) : null;

  const bare = raw.replace(/^@/, "");
  if (!/[/.]/.test(raw) || /^@/.test(raw)) {
    // A bare handle: X by default; YouTube handles that X can't have (dots, dashes, too long).
    if (X_HANDLE.test(bare)) return xSource(bare);
    if (YT_HANDLE.test(bare)) return ytHandle(bare);
    return null;
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);

  if (REDDIT_HOSTS.test(url.hostname)) {
    const [kind, name, tab, id] = parts;
    if (!/^(?:u|user)$/i.test(kind ?? "") || !REDDIT_NAME.test(name ?? "")) return null;
    // One post on their own page is a thread; their list of comments is them.
    return tab === "comments" && id ? null : redditSource(name);
  }

  if (X_HOSTS.test(url.hostname)) {
    if (parts.length !== 1) return null; // /status/…, /lists/…
    const h = parts[0];
    if (!X_HANDLE.test(h) || X_RESERVED.has(h.toLowerCase())) return null;
    return xSource(h);
  }

  if (YT_HOSTS.test(url.hostname)) {
    const [first, second] = parts;
    if (!first) return null;
    if (first.startsWith("@")) {
      const h = decodeURIComponent(first.slice(1));
      return YT_HANDLE.test(h) ? ytHandle(h) : null;
    }
    if (first === "channel" && second && /^UC[A-Za-z0-9_-]{22}$/.test(second)) {
      return {
        platform: "youtube",
        handle: second,
        url: `https://www.youtube.com/channel/${second}`,
      };
    }
    if ((first === "c" || first === "user") && second && YT_HANDLE.test(second)) {
      return {
        platform: "youtube",
        handle: second,
        url: `https://www.youtube.com/${first}/${second}`,
      };
    }
    return null; // /watch, /shorts, /playlist
  }
  return null;
}

const xSource = (h: string): MapSource => ({ platform: "x", handle: h, url: `https://x.com/${h}` });
const redditSource = (h: string): MapSource => ({
  platform: "reddit",
  handle: h,
  url: `https://www.reddit.com/user/${h}/`,
});
const ytHandle = (h: string): MapSource => ({
  platform: "youtube",
  handle: `@${h}`,
  url: `https://www.youtube.com/@${h}`,
});

/** How many items a scope reads at most. */
export function scopeLimit(scope: MapScope): number {
  if (scope.mode === "latest" && scope.count) return Math.min(scope.count, MAP_MAX_ITEMS);
  return MAP_MAX_ITEMS;
}

export function validScope(value: unknown): MapScope | null {
  const s = value as Partial<{ mode: string; count: unknown; since: unknown }> | null;
  if (!s || typeof s !== "object") return null;
  if (s.mode === "latest") {
    if (s.count === null) return { mode: "latest", count: null };
    const n = Number(s.count);
    if (Number.isInteger(n) && n >= 1 && n <= MAP_MAX_ITEMS) return { mode: "latest", count: n };
    return null;
  }
  if (s.mode === "since" && typeof s.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.since)) {
    const t = Date.parse(`${s.since}T00:00:00Z`);
    if (Number.isFinite(t) && t < Date.now()) return { mode: "since", since: s.since };
  }
  return null;
}

/** Apify prices (ADR 0078) plus Claude, rounded up. A post may be a whole thread. */
const PER_ITEM_USD = {
  x: 0.0004 + 0.0005,
  youtube: 0.0013 + 0.0025 + 0.0006,
  reddit: 0.002 + 0.0005,
};

export function estimate(platform: MapPlatform, items: number): MapPreview["estimate"] {
  const usd = items * PER_ITEM_USD[platform] + 0.05;
  const minutes = platform === "youtube" ? 3 + items / 40 : 2 + items / 150;
  return { items, usd: Math.ceil(usd * 100) / 100, minutes: Math.ceil(minutes) };
}

// ── Tweets (apidojo/tweet-scraper) ──────────────────────────────────────

/** The search that finds an account's posts. */
export function tweetSearch(handle: string, scope: MapScope, skipReplies: boolean): string {
  const parts = [`from:${handle}`];
  if (scope.mode === "since") parts.push(`since:${scope.since}`);
  if (skipReplies) parts.push("-filter:replies", "-filter:retweets");
  return parts.join(" ");
}

export interface ScrapedTweet {
  type?: string;
  id?: string;
  text?: string;
  fullText?: string;
  url?: string;
  twitterUrl?: string;
  createdAt?: string;
  likeCount?: number;
  viewCount?: number;
  replyCount?: number;
  isReply?: boolean;
  isRetweet?: boolean;
  author?: { userName?: string; name?: string; profilePicture?: string };
  noResults?: boolean;
}

export interface ItemRow {
  item_id: string;
  kind: MapItem["kind"];
  url: string;
  title: string | null;
  text: string;
  published_at: string | null;
  likes: number | null;
  views: number | null;
  duration_seconds: number | null;
  thumbnail_url: string | null;
  has_transcript: boolean | null;
}

function isoDate(value: string | undefined): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** The account's own posts, each once. */
export function tweetRows(items: ScrapedTweet[], handle: string, skipReplies: boolean): ItemRow[] {
  const seen = new Set<string>();
  const rows: ItemRow[] = [];
  for (const t of items) {
    if (!t.id || t.noResults) continue;
    if (t.author?.userName && t.author.userName.toLowerCase() !== handle.toLowerCase()) continue;
    if (skipReplies && (t.isReply || t.isRetweet)) continue;
    const text = (t.fullText || t.text || "").trim();
    if (!text || seen.has(t.id)) continue;
    seen.add(t.id);
    rows.push({
      item_id: t.id,
      kind: "tweet",
      url: t.url || t.twitterUrl || `https://x.com/${handle}/status/${t.id}`,
      title: null,
      text,
      published_at: isoDate(t.createdAt),
      likes: t.likeCount ?? null,
      views: t.viewCount ?? null,
      duration_seconds: null,
      thumbnail_url: null,
      has_transcript: null,
    });
  }
  return rows;
}

// ── Videos (streamers/youtube-channel-scraper, johnvc/YoutubeTranscripts) ──

export interface ScrapedVideo {
  id?: string;
  type?: string;
  title?: string;
  url?: string;
  date?: string;
  duration?: string;
  viewCount?: number;
  thumbnailUrl?: string;
  channelName?: string;
  channelAvatarUrl?: string;
  channelTotalVideos?: number;
}

/** "54:26" or "1:02:03" → seconds. */
export function durationSeconds(value: string | undefined): number | null {
  if (!value || !/^\d+(:\d{1,2}){1,2}$/.test(value)) return null;
  return value.split(":").reduce((s, part) => s * 60 + Number(part), 0);
}

const UNIT_MS: Record<string, number> = {
  second: 1e3,
  minute: 6e4,
  hour: 3.6e6,
  day: 8.64e7,
  week: 6.048e8,
  month: 2.592e9,
  year: 3.1536e10,
};

/** YouTube's "3 weeks ago" (or an ISO date), roughly, as a date. */
export function approximateDate(value: string | undefined, now = Date.now()): string | null {
  if (!value) return null;
  const m = /(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i.exec(value);
  if (m) return new Date(now - Number(m[1]) * UNIT_MS[m[2].toLowerCase()]).toISOString();
  return isoDate(value);
}

/** A title without its re-upload tags: "[NO ADS + EARLY ACCESS] Foo" and "Foo" match. */
export function titleKey(title: string): string {
  return title
    .replace(/\[[^\]]*\]|\([^)]*(?:no ads|early access|re-?upload|ad[- ]free)[^)]*\)/gi, " ")
    .replace(/\b(?:no ads|early access|ad[- ]free)\b/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The channel's videos, with re-uploads of the same video counted once (the first listed kept). */
export function videoRows(
  items: ScrapedVideo[],
  now = Date.now(),
): { rows: ItemRow[]; duplicates: number } {
  const byKey = new Map<string, ItemRow>();
  const ids = new Set<string>();
  let duplicates = 0;
  for (const v of items) {
    if (!v.id || !v.title || ids.has(v.id)) continue;
    if (v.type && v.type !== "video") continue;
    ids.add(v.id);
    const key = titleKey(v.title) || v.id;
    if (byKey.has(key)) {
      duplicates++;
      continue;
    }
    byKey.set(key, {
      item_id: v.id,
      kind: "video",
      url: v.url || `https://www.youtube.com/watch?v=${v.id}`,
      title: v.title,
      text: "",
      published_at: approximateDate(v.date, now),
      likes: null,
      views: v.viewCount ?? null,
      duration_seconds: durationSeconds(v.duration),
      thumbnail_url: v.thumbnailUrl ?? null,
      has_transcript: null,
    });
  }
  return { rows: [...byKey.values()], duplicates };
}

export interface ScrapedTranscript {
  // The scraper's clean output has these as "True"/"False".
  success?: boolean | string;
  is_permanent_error?: boolean | string;
  url?: string;
  video_id?: string;
  non_timestamped?: string;
  /** Its lines, times in seconds. From the actor's docs: check before use. */
  timestamped?: { text: string; start: number; duration?: number }[];
  title?: string;
  description?: string;
}

const yes = (v: unknown) => v === true || v === "True" || v === "true";

/** A transcript's text, or null when the scraper got none. */
export function transcriptText(t: ScrapedTranscript): string | null {
  return yes(t.success) && t.non_timestamped?.trim() ? t.non_timestamped : null;
}

/** Videos with no transcript yet whose failure was temporary (or unreported). */
export function retryableMisses(ids: string[], items: ScrapedTranscript[]): string[] {
  const got = new Set<string>();
  const permanent = new Set<string>();
  for (const t of items) {
    const id = t.video_id ?? /[?&]v=([\w-]{11})/.exec(t.url ?? "")?.[1];
    if (!id) continue;
    if (transcriptText(t)) got.add(id);
    else if (yes(t.is_permanent_error)) permanent.add(id);
  }
  return ids.filter((id) => !got.has(id) && !permanent.has(id));
}

// ── Profiles (free, best effort: a map works without them) ─────────────

export interface Profile {
  name: string | null;
  avatarUrl: string | null;
  total: number | null;
}

const NO_PROFILE: Profile = { name: null, avatarUrl: null, total: null };

export async function xProfile(handle: string): Promise<Profile> {
  try {
    const res = await fetch(`https://api.fxtwitter.com/2/profile/${encodeURIComponent(handle)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return NO_PROFILE;
    const d = (await res.json()) as {
      user?: { name?: string; avatar_url?: string; statuses?: number };
    };
    return {
      name: d.user?.name ?? null,
      avatarUrl: d.user?.avatar_url ?? null,
      total: d.user?.statuses ?? null,
    };
  } catch {
    return NO_PROFILE;
  }
}

const decodeEntities = (s: string) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

export function parseChannelPage(html: string): Profile {
  const meta = (p: string) =>
    new RegExp(`<meta property="og:${p}" content="([^"]*)"`).exec(html)?.[1] ?? null;
  const title = meta("title");
  return { name: title ? decodeEntities(title) : null, avatarUrl: meta("image"), total: null };
}

export async function youtubeProfile(url: string): Promise<Profile> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
        "Accept-Language": "en",
        // Past the cookie-consent page.
        Cookie: "SOCS=CAI; CONSENT=YES+1",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return NO_PROFILE;
    return parseChannelPage(await res.text());
  } catch {
    return NO_PROFILE;
  }
}

export function profileFor(source: MapSource): Promise<Profile> {
  if (source.platform === "x") return xProfile(source.handle);
  if (source.platform === "youtube") return youtubeProfile(source.url);
  // Reddit refuses servers. A user's name is their handle; the picture comes with the map.
  return Promise.resolve({ ...NO_PROFILE, name: source.handle });
}

/** What an account's items are called, in progress lines and to Claude. */
export function itemWords(platform: MapPlatform): string {
  return { x: "posts", youtube: "videos", reddit: "posts and comments" }[platform];
}

/** An account by its name, or its handle as its site writes it. */
export function accountName(map: { platform: MapPlatform; handle: string; name: string | null }) {
  return map.name ?? `${{ x: "@", youtube: "", reddit: "u/" }[map.platform]}${map.handle}`;
}
