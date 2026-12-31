import type { InboxSuggestion, Summary } from "@cliphy/shared";
import { isReddit } from "@cliphy/shared";
import { formatDuration, shortDate } from "./maps";

/** Still being summarized. */
export function isWorking(clip: Pick<Summary, "status">): boolean {
  return clip.status === "pending" || clip.status === "processing";
}

/** The list without one row; the same list when it isn't there. */
export function withoutId<T extends { id: string }>(list: T[], id: string): T[] {
  return list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list;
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

/** Where a clip is from: channel, author, subreddit or site. */
export function clipSource(clip: Summary): string {
  if (isReddit(clip)) {
    const name = clip.sourceMetadata?.siteName;
    return typeof name === "string" ? name : "Reddit";
  }
  return clip.videoChannel || clip.author || host(clip.sourceUrl) || "";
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
