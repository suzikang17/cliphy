import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanRedditUrl, isRedditThread, readThreadText, threadText } from "@cliphy/shared";
import { fetchThread, redditFields, toThread } from "../extractors/reddit.js";

const post = {
  _type: "post",
  _status: "found",
  id: "abc123",
  title: "Which kiln should I buy first?",
  selftext: "I have a small garage and a normal outlet.",
  author: "claypot",
  subreddit: "Pottery",
  score: 41,
  num_comments: 5,
  permalink: "/r/Pottery/comments/abc123/which_kiln/",
  createdAt: "2026-12-20T10:00:00.000000+0000",
  is_self: true,
  url: "https://www.reddit.com/r/Pottery/comments/abc123/which_kiln/",
};
const comment = (id: string, over: Record<string, unknown> = {}) => ({
  _type: "comment",
  _status: "found",
  id: `t1_${id}`,
  author: `person_${id}`,
  body: `Words of ${id}`,
  score: 1,
  depth: 0,
  ...over,
});

describe("Reddit links", () => {
  it("knows a thread, however it was shared, from the rest of Reddit", () => {
    for (const url of [
      "https://www.reddit.com/r/Pottery/comments/abc123/which_kiln/",
      "https://old.reddit.com/r/Pottery/comments/abc123",
      "https://reddit.com/r/Pottery/s/AbCdEf1234",
      "https://www.reddit.com/user/claypot/comments/abc123/x/",
      "https://redd.it/abc123",
    ])
      expect(isRedditThread(url), url).toBe(true);
    for (const url of [
      "https://www.reddit.com/r/Pottery/",
      "https://www.reddit.com/",
      "https://i.redd.it/pic.jpg",
      "https://notreddit.com/r/Pottery/comments/abc123/",
      "nonsense",
    ])
      expect(isRedditThread(url), url).toBe(false);
  });
  it("drops what a share adds, so one thread is one link", () => {
    const clean = "https://www.reddit.com/r/Pottery/comments/abc123/which_kiln/";
    expect(
      cleanRedditUrl("https://reddit.com/r/Pottery/comments/abc123/which_kiln/?utm_source=share"),
    ).toBe(clean);
    expect(
      cleanRedditUrl("https://old.reddit.com/r/Pottery/comments/abc123/which_kiln/k9/#top"),
    ).toBe(clean);
    expect(cleanRedditUrl("https://reddit.com/r/Pottery/s/AbCdEf1234?x=1")).toBe(
      "https://www.reddit.com/r/Pottery/s/AbCdEf1234",
    );
    expect(cleanRedditUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
  });
});

describe("a thread", () => {
  it("puts replies under what they answer, best first, without bots and removed ones", () => {
    const t = toThread([
      post,
      comment("rules", { author: "AutoModerator", score: 1, isStickied: true }),
      comment("reply", { parentId: "t1_low", depth: 1, score: 90 }),
      comment("low", { score: 3 }),
      comment("high", { score: 50 }),
      comment("gone", { body: "[deleted]", score: 70 }),
      comment("under", { parentId: "t1_gone", depth: 1, score: 2 }),
    ]);
    expect(t.comments.map((c) => [c.author, c.depth])).toEqual([
      ["person_high", 0],
      ["person_low", 0],
      ["person_reply", 1],
      ["person_under", 0],
    ]);
  });
  it("undoes Reddit's escaping", () => {
    const t = toThread([post, comment("x", { body: "Q&amp;A &gt; blog\n\n&#x200B;" })]);
    expect(t.comments[0].text).toBe("Q&A > blog");
  });
  it("reads back from its text as it was written", () => {
    const comments = [
      { author: "a-b_c", score: 12, depth: 0, text: "First line\n\nSecond line" },
      { author: "d", score: -3, depth: 2, text: "No" },
    ];
    const text = threadText({ text: "The question", comments });
    expect(readThreadText(text)).toEqual({ text: "The question", comments });
    expect(readThreadText(threadText({ text: "", comments }))).toEqual({ text: "", comments });
    expect(readThreadText("An article")).toEqual({ text: "An article", comments: [] });
  });
  it("fills in the clip", () => {
    expect(redditFields(toThread([post, comment("x")]))).toMatchObject({
      video_title: "Which kiln should I buy first?",
      author: "claypot",
      excerpt: "I have a small garage and a normal outlet.",
      published_at: "2026-12-20T10:00:00.000Z",
      source_metadata: {
        kind: "reddit",
        siteName: "r/Pottery",
        commentCount: 5,
        score: 41,
      },
    });
  });
});

describe("fetchThread", () => {
  const fetchMock = vi.fn();
  const json = (body: unknown) => new Response(JSON.stringify(body));
  const run = (status: string) =>
    json({ data: { id: "run1", defaultDatasetId: "ds1", status, usageTotalUsd: 0.1 } });
  beforeEach(() => {
    vi.stubEnv("APIFY_TOKEN", "t");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("asks for the top hundred comments, waits for the run and reads it", async () => {
    fetchMock
      .mockResolvedValueOnce(run("RUNNING"))
      .mockResolvedValueOnce(run("RUNNING"))
      .mockResolvedValueOnce(run("SUCCEEDED"))
      .mockResolvedValueOnce(json([post, comment("x")]));
    const t = await fetchThread("https://redd.it/abc123");
    expect(t.title).toBe("Which kiln should I buy first?");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      postUrls: ["https://redd.it/abc123"],
      maxCommentsPerPost: 100,
      sort: "top",
    });
    expect(fetchMock.mock.calls[1][0]).toContain("waitForFinish=");
  });
  it("says so, once, when there is no such thread", async () => {
    fetchMock
      .mockResolvedValueOnce(run("SUCCEEDED"))
      .mockResolvedValueOnce(json([{ _type: "post", _status: "not_found" }]));
    await expect(fetchThread("https://redd.it/zzz")).rejects.toMatchObject({
      name: "NonRetriableError",
      message: "Reddit has no such thread, or it is private",
    });
  });
});
