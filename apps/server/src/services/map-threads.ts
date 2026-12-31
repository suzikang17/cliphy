/**
 * An X account's threads, for its map. The scraper's search leaves out every
 * reply, and the posts after a thread's opener are the author's replies to
 * themselves: without this a map has "Five ideas:" and none of the five.
 * FxTwitter gives a post's whole thread for free, one call each.
 */
import { mapFxThread } from "./extractors/tweet.js";
import type { ItemRow, ScrapedTweet } from "./map-sources.js";

export interface Thread {
  text: string;
  /** The thread's posts, opener first. */
  ids: string[];
}

/** FxTwitter returns about 30 to 40 posts of a longer thread: from here on, ask again from its end. */
const MAYBE_PARTIAL = 20;
const MAX_PAGES = 8;

/** Of the kept posts, those that may open a thread. A post nobody replied to has none. */
export function threadCandidates(items: ScrapedTweet[], kept: string[]): string[] {
  const keep = new Set(kept);
  const out = new Set<string>();
  for (const t of items) {
    if (t.id && keep.has(t.id) && !t.isReply && !t.isRetweet && t.replyCount !== 0) out.add(t.id);
  }
  return [...out];
}

interface Answer {
  status?: { id?: string };
  thread?: { id?: string }[] | null;
}

async function ask(id: string, fetcher: typeof fetch): Promise<Answer | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher(`https://api.fxtwitter.com/2/thread/${id}`, {
        headers: { "user-agent": "Cliphy" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return (await res.json()) as Answer;
    } catch {
      // Tried once more, then left.
    }
  }
  return null;
}

/** The post with the rest of its author's thread, or null when it can't be read. */
export async function readThread(
  id: string,
  fetcher: typeof fetch = fetch,
): Promise<Thread | null> {
  const first = await ask(id, fetcher);
  if (!first) return null;
  const posts = [...(first.thread ?? [])];
  const seen = new Set(posts.map((p) => p.id));
  for (let page = 1; posts.length >= MAYBE_PARTIAL && page < MAX_PAGES; page++) {
    const last = posts.at(-1)?.id;
    const more = last ? ((await ask(last, fetcher))?.thread ?? []) : [];
    const fresh = more.filter((p) => p.id && !seen.has(p.id));
    if (fresh.length === 0) break;
    for (const p of fresh) {
      seen.add(p.id);
      posts.push(p);
    }
  }
  const clip = mapFxThread({ ...first, thread: posts }, id);
  return clip?.text ? { text: clip.text, ids: clip.threadTweetIds } : null;
}

/** The rows with each thread whole on its opener, and the ids of rows that were only parts of one. */
export function applyThreads(
  rows: ItemRow[],
  threads: Map<string, Thread | null>,
): { rows: ItemRow[]; parts: string[] } {
  const partIds = new Set<string>();
  for (const [opener, thread] of threads) {
    for (const id of thread?.ids ?? []) if (id !== opener) partIds.add(id);
  }
  return {
    rows: rows
      .filter((r) => !partIds.has(r.item_id))
      .map((r) => ({ ...r, text: threads.get(r.item_id)?.text ?? r.text })),
    parts: rows.filter((r) => partIds.has(r.item_id)).map((r) => r.item_id),
  };
}
