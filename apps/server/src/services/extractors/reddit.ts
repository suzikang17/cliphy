import { threadText, type RedditClipMetadata, type RedditComment } from "@cliphy/shared";
import { cut } from "../../lib/cut.js";
import { NonRetriableError } from "../../lib/job-errors.js";
import { ACTORS, apifyConfigured, datasetItems, runFinished, startRun, waitRun } from "../apify.js";

/**
 * A Reddit thread, read through Apify (ADR 0082): Reddit answers a server's
 * own request with 403. The post and its top comments, about ten cents.
 */

/** Comments read from a thread, the best first. */
export const MAX_COMMENTS = 100;
/** How long to wait for the scraper; a thread takes about ten seconds. */
const WAITS = 4;
const WAIT_SECS = 45;

export interface RedditThread {
  title: string;
  text: string;
  author: string;
  subreddit: string;
  score: number;
  commentCount: number;
  publishedAt: string | null;
  imageUrl: string | null;
  comments: RedditComment[];
}

/** What the scraper found: the post first, then its comments, told apart by `_type`. */
interface Item {
  _type?: string;
  _status?: string;
  id?: string;
  author?: string | null;
  score?: number | null;
  createdAt?: string;
  title?: string;
  selftext?: string;
  subreddit?: string;
  num_comments?: number;
  url?: string;
  body?: string | null;
  parentId?: string | null;
  isStickied?: boolean;
  isDeleted?: boolean;
  isRemoved?: boolean;
}

/** Reddit sends a few characters escaped, and blank lines as a zero-width space. */
const plain = (text: string) =>
  text
    .replace(/&#x200B;|\u200b/gi, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

const unreadable = (c: Item) =>
  !c.body?.trim() ||
  c.isDeleted ||
  c.isRemoved ||
  /^\[(deleted|removed)\]$/.test(c.body.trim()) ||
  c.author === "AutoModerator";

/** Each comment under the one it answers, the best first on every level. */
function inOrder(items: Item[]): RedditComment[] {
  const kept = items.filter((c) => !unreadable(c));
  const ids = new Set(kept.map((c) => c.id));
  const under = new Map<string, Item[]>();
  for (const c of kept) {
    // An answer to a comment that isn't here stands on its own.
    const parent = c.parentId && ids.has(c.parentId) ? c.parentId : "";
    under.set(parent, [...(under.get(parent) ?? []), c]);
  }
  const out: RedditComment[] = [];
  const add = (parent: string, depth: number) => {
    const list = (under.get(parent) ?? []).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    for (const c of list) {
      out.push({
        author: c.author || "unknown",
        score: c.score ?? 0,
        depth,
        text: plain(c.body!),
      });
      if (c.id) add(c.id, depth + 1);
    }
  };
  add("", 0);
  return out;
}

export function toThread(items: Item[]): RedditThread {
  const post = items.find((i) => i._type === "post");
  if (!post || post._status === "not_found" || !post.title)
    throw new NonRetriableError("Reddit has no such thread, or it is private");
  const at = post.createdAt ? new Date(post.createdAt.replace(/\+0000$/, "Z")) : null;
  return {
    title: plain(post.title),
    text: plain(post.selftext ?? ""),
    author: post.author || "unknown",
    subreddit: post.subreddit ?? "",
    score: post.score ?? 0,
    commentCount: post.num_comments ?? 0,
    publishedAt: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
    imageUrl: post.url && /^https:\/\/i\.redd\.it\//.test(post.url) ? post.url : null,
    comments: inOrder(items.filter((i) => i._type === "comment")),
  };
}

export async function fetchThread(url: string): Promise<RedditThread> {
  if (!apifyConfigured()) throw new NonRetriableError("Reddit threads can't be read here");
  let run = await startRun(
    ACTORS.redditThread,
    { postUrls: [url], maxCommentsPerPost: MAX_COMMENTS, sort: "top" },
    WAITS * WAIT_SECS,
  );
  for (let i = 0; i < WAITS && !runFinished(run.status); i++)
    run = await waitRun(run.id, WAIT_SECS);
  if (run.status !== "SUCCEEDED") throw new Error(`Reading the thread stopped: ${run.status}`);
  return toThread(await datasetItems<Item>(run.datasetId, 1000));
}

/** What a thread adds to its clip's row. */
export function redditFields(t: RedditThread): Record<string, unknown> {
  const meta: RedditClipMetadata = {
    kind: "reddit",
    siteName: `r/${t.subreddit}`,
    commentCount: t.commentCount,
    score: t.score,
  };
  return {
    video_title: t.title,
    author: t.author,
    content: threadText(t),
    excerpt: cut(t.text || (t.comments[0]?.text ?? ""), 200) || null,
    hero_image_url: t.imageUrl,
    published_at: t.publishedAt,
    source_metadata: meta,
  };
}
