import { describe, expect, it } from "vitest";
import { applyThreads, readThread, threadCandidates } from "../map-threads.js";
import type { ItemRow, ScrapedTweet } from "../map-sources.js";

const post = (id: number, text = `post ${id}`) => ({
  id: String(id),
  text,
  author: { screen_name: "maren", name: "Maren" },
});

/** FxTwitter, answering from a table of post id → thread. */
function fx(threads: Record<string, ReturnType<typeof post>[] | number>) {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    const id = url.split("/").at(-1)!;
    asked.push(id);
    const t = threads[id];
    if (!t || typeof t === "number") return new Response("{}", { status: t || 404 });
    return Response.json({ status: t.find((p) => p.id === id), thread: t });
  }) as unknown as typeof fetch;
  return { fetcher, asked };
}

const row = (id: string, text: string): ItemRow => ({
  item_id: id,
  kind: "tweet",
  url: `https://x.com/maren/status/${id}`,
  title: null,
  text,
  published_at: null,
  likes: 7,
  views: null,
  duration_seconds: null,
  thumbnail_url: null,
  has_transcript: null,
});

describe("threadCandidates", () => {
  it("asks about the account's own openers that have a reply, or no count", () => {
    const own = { author: { userName: "Maren" } };
    const items: ScrapedTweet[] = [
      { ...own, id: "1", replyCount: 3 },
      { ...own, id: "2", replyCount: 0 },
      { ...own, id: "3" },
      { ...own, id: "4", replyCount: 2, isReply: true },
      { ...own, id: "5", replyCount: 2, isRetweet: true },
    ];
    expect(threadCandidates(items, ["1", "2", "3", "4", "5"])).toEqual(["1", "3"]);
    expect(threadCandidates(items, ["3"])).toEqual(["3"]);
  });
});

describe("readThread", () => {
  it("joins the author's thread in order", async () => {
    const { fetcher } = fx({
      "1": [post(1, "Five ideas:"), post(2, "1. Vans"), post(3, "2. Ice")],
    });
    expect(await readThread("1", fetcher)).toEqual({
      text: "Five ideas:\n\n1. Vans\n\n2. Ice",
      ids: ["1", "2", "3"],
    });
  });
  it("carries on from the last post when a long thread comes back in part", async () => {
    const all = Array.from({ length: 45 }, (_, i) => post(i + 1));
    const { fetcher, asked } = fx({
      "1": all.slice(0, 31),
      "31": all.slice(5),
      "45": all.slice(20),
    });
    const thread = await readThread("1", fetcher);
    expect(thread?.ids).toEqual(all.map((p) => p.id));
    expect(asked).toEqual(["1", "31", "45"]);
  });
  it("tries once more, then gives up without throwing", async () => {
    const { fetcher, asked } = fx({ "1": 500 });
    expect(await readThread("1", fetcher)).toBeNull();
    expect(asked).toHaveLength(2);
  });
});

describe("applyThreads", () => {
  it("puts the whole thread on its opener and drops the parts listed on their own", () => {
    const { rows, parts } = applyThreads(
      [row("1", "Five ideas:"), row("2", "1. Vans"), row("9", "Alone")],
      new Map([
        ["1", { text: "Five ideas:\n\n1. Vans", ids: ["1", "2"] }],
        ["9", null],
      ]),
    );
    expect(rows.map((r) => [r.item_id, r.text, r.likes])).toEqual([
      ["1", "Five ideas:\n\n1. Vans", 7],
      ["9", "Alone", 7],
    ]);
    expect(parts).toEqual(["2"]);
  });
});
