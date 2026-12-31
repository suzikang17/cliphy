/**
 * What a Reddit user posted and commented, as map items (ADR 0084). Reddit's
 * own ids are the items' ids: t3_… a post, t1_… a comment.
 */
import { commentTitle } from "@cliphy/shared";
import type { ItemRow } from "./map-sources.js";

/** Read at once by a check: the scraper charges for all it returns, new or not. */
export const CHECK_FIRST = 10;
/** What one post or comment costs. A run's own figure comes in late, as 0. */
export const REDDIT_ITEM_USD = 0.002;

/** Reddit's own fields, as the scraper passes them on, and its word on the user. */
export interface RedditItem {
  _status?: "found" | "not_found" | "unavailable" | (string & {});
  /** t3_… or t1_… */
  name?: string;
  title?: string;
  selftext?: string;
  body?: string;
  /** The title of the post a comment is under. */
  link_title?: string;
  permalink?: string;
  url?: string;
  score?: number;
  createdAt?: string;
  removed_by_category?: string | null;
}

/** Reddit sends a few characters escaped, and blank lines as a zero-width space. */
export const plain = (text: string) =>
  text
    .replace(/&#x200B;|\u200b/gi, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

const gone = (text: string) => /^\[(deleted|removed)\]$/.test(text);

export function redditRows(items: RedditItem[]): ItemRow[] {
  const rows = new Map<string, ItemRow>();
  for (const i of items) {
    if (!i.name || !i.permalink || i.removed_by_category || rows.has(i.name)) continue;
    const comment = i.name.startsWith("t1_");
    const text = plain((comment ? i.body : i.selftext) ?? "");
    const title = plain((comment ? i.link_title : i.title) ?? "");
    if (gone(text) || !title || (comment && !text)) continue;
    const at = Date.parse(i.createdAt ?? "");
    rows.set(i.name, {
      item_id: i.name,
      kind: comment ? "comment" : "post",
      url: new URL(i.permalink, "https://www.reddit.com").href,
      title: comment ? commentTitle(title) : title,
      text,
      published_at: Number.isFinite(at) ? new Date(at).toISOString() : null,
      likes: i.score ?? null,
      views: null,
      duration_seconds: null,
      thumbnail_url: !comment && /^https:\/\/i\.redd\.it\//.test(i.url ?? "") ? i.url! : null,
      has_transcript: null,
    });
  }
  return [...rows.values()];
}
