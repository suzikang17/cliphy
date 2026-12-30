import type { InboxResponse, InboxSuggestion, Summary } from "@cliphy/shared";
import { formatDuration, shortDate } from "./maps";

/** What waits in the Inbox: unread clips plus suggestions. */
export function inboxCount(data: Pick<InboxResponse, "unread" | "suggestions"> | null): number {
  return data ? data.unread.length + data.suggestions.length : 0;
}

/** The bottom bar's badge: nothing at 0, "99+" past 99. */
export function badgeText(count: number): string {
  if (count <= 0) return "";
  return count > 99 ? "99+" : String(count);
}

/** No digest, no podcasts, no YouTube subscriptions: nothing can suggest. */
export function hasNoSources(sources: InboxResponse["sources"]): boolean {
  return !sources.digest && sources.podcasts === 0 && sources.youtube === 0;
}

/** Still being summarized. */
export function isWorking(clip: Pick<Summary, "status">): boolean {
  return clip.status === "pending" || clip.status === "processing";
}

/** The list without one row; the same list when it isn't there. */
export function withoutId<T extends { id: string }>(list: T[], id: string): T[] {
  return list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list;
}

/** A row put back where it was, after a failed Done/Save/Skip. */
export function putBack<T extends { id: string }>(list: T[], item: T, index: number): T[] {
  if (list.some((x) => x.id === item.id)) return list;
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** "now", "5m", "3h", "2d", then a date. */
export function ago(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const mins = Math.floor((now.getTime() - t) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return shortDate(iso, now);
}

function host(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Where a clip is from: channel, author or site. */
export function clipSource(clip: Summary): string {
  return clip.videoChannel || clip.author || host(clip.sourceUrl) || "";
}

/** "Lex Fridman · 3h" under a clip's title. */
export function clipMeta(clip: Summary, now: Date = new Date()): string {
  return [clipSource(clip), ago(clip.createdAt, now)].filter(Boolean).join(" · ");
}

/** "Podcast name · 1 h 5 min · 2d" under a suggestion's title. */
export function suggestionMeta(s: InboxSuggestion, now: Date = new Date()): string {
  return [
    s.channel,
    s.kind === "episode" && s.durationSeconds ? formatDuration(s.durationSeconds) : null,
    ago(s.publishedAt, now),
  ]
    .filter(Boolean)
    .join(" · ");
}

// The bottom bar's count, from the Inbox screen's last load.
type CountListener = (count: number) => void;
let lastCount = 0;
const countListeners = new Set<CountListener>();

export function setInboxCount(count: number): void {
  if (count === lastCount) return;
  lastCount = count;
  for (const l of countListeners) l(count);
}

export function getInboxCount(): number {
  return lastCount;
}

export function onInboxCount(listener: CountListener): () => void {
  countListeners.add(listener);
  return () => {
    countListeners.delete(listener);
  };
}
