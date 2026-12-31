import type { Summary } from "./types";

/** A Reddit thread: a full link, a share link (/s/…) or redd.it. Not a subreddit. */
export function isRedditThread(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    if (/^(www\.)?redd\.it$/.test(hostname)) return /^\/[a-z0-9]+\/?$/i.test(pathname);
    if (!/^([a-z0-9-]+\.)?reddit\.com$/.test(hostname)) return false;
    return /^\/((r|u|user)\/[^/]+\/)?comments\/[a-z0-9]+|^\/(r|u|user)\/[^/]+\/s\/[a-z0-9]+/i.test(
      pathname,
    );
  } catch {
    return false;
  }
}

/** The thread's own address, without what a share adds or the comment it points at. */
export function cleanRedditUrl(url: string): string {
  if (!isRedditThread(url)) return url;
  const { hostname, pathname } = new URL(url);
  if (hostname.endsWith("redd.it")) return `https://redd.it${pathname}`;
  const thread = /^\/(?:(?:r|u|user)\/[^/]+\/)?comments\/[^/]+(?:\/[^/]+)?\/?/.exec(pathname)?.[0];
  return `https://www.reddit.com${thread ?? pathname}`;
}

/**
 * Reddit's own id for what a link names: "t1_…" a comment, "t3_…" a post. Null
 * for a share link, which names neither. The same rule as `clip_external_id`
 * in migration 067.
 */
export function redditId(url: string): string | null {
  const short = /^https?:\/\/(?:www\.)?redd\.it\/([a-z0-9]+)\/?(?:[?#]|$)/i.exec(url);
  if (short) return `t3_${short[1].toLowerCase()}`;
  const m =
    /^https?:\/\/(?:[a-z0-9-]+\.)?reddit\.com\/(?:(?:r|u|user)\/[^/?#]+\/)?comments\/([a-z0-9]+)(?:\/[^/?#]*\/([a-z0-9]+))?/i.exec(
      url,
    );
  if (!m) return null;
  return (m[2] ? `t1_${m[2]}` : `t3_${m[1]}`).toLowerCase();
}

/** One comment, found by a map of who wrote it, and not the thread it is in. */
export function isRedditComment(clip: Pick<Summary, "sourceType" | "sourceUrl">): boolean {
  return clip.sourceType === "web" && !!redditId(clip.sourceUrl ?? "")?.startsWith("t1_");
}

/** What a comment is called wherever a clip has a title. */
export const commentTitle = (postTitle: string) => `Comment on “${postTitle}”`;

/** A clip that is a Reddit thread or comment, read or still waiting to be. */
export function isReddit(clip: Pick<Summary, "sourceType" | "sourceUrl">): boolean {
  return clip.sourceType === "web" && !!clip.sourceUrl && isRedditThread(clip.sourceUrl);
}

export interface RedditComment {
  author: string;
  score: number;
  /** 0 answers the post, 1 answers a comment, and so on. */
  depth: number;
  text: string;
}

const HEAD = /^(↳*) ?u\/(\S+) · (-?\d+) points?$/;

/** A thread as the text of a clip: the post, then each comment under who wrote it. */
export function threadText(thread: { text: string; comments: RedditComment[] }): string {
  const blocks = thread.comments.map((c) => {
    const marks = c.depth ? `${"↳".repeat(c.depth)} ` : "";
    return `${marks}u/${c.author} · ${c.score} ${Math.abs(c.score) === 1 ? "point" : "points"}\n${c.text}`;
  });
  return [thread.text, ...blocks].filter(Boolean).join("\n\n");
}

/** That text, taken apart again. Text that is no thread comes back whole. */
export function readThreadText(content: string): { text: string; comments: RedditComment[] } {
  const before: string[] = [];
  const found: { comment: RedditComment; lines: string[] }[] = [];
  for (const line of content.split("\n")) {
    const head = HEAD.exec(line);
    if (head) {
      const comment = { author: head[2], score: Number(head[3]), depth: head[1].length, text: "" };
      found.push({ comment, lines: [] });
    } else (found[found.length - 1]?.lines ?? before).push(line);
  }
  return {
    text: before.join("\n").trim(),
    comments: found.map(({ comment, lines }) => ({ ...comment, text: lines.join("\n").trim() })),
  };
}
