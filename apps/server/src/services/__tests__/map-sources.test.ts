import { describe, expect, it, vi } from "vitest";
import {
  resolveSource,
  videoIdOf,
  approximateDate,
  durationSeconds,
  estimate,
  parseChannelPage,
  parseSource,
  retryableMisses,
  transcriptText,
  scopeLimit,
  titleKey,
  tweetRows,
  tweetSearch,
  validScope,
  videoRows,
} from "../map-sources.js";

describe("parseSource", () => {
  it("reads X profile links and handles", () => {
    expect(parseSource("https://x.com/paulg")).toMatchObject({ platform: "x", handle: "paulg" });
    expect(parseSource("twitter.com/paulg/")).toMatchObject({ platform: "x", handle: "paulg" });
    expect(parseSource("@paulg")).toMatchObject({ platform: "x", url: "https://x.com/paulg" });
  });
  it("reads YouTube channel links", () => {
    expect(parseSource("https://www.youtube.com/@thekoerneroffice/videos")).toMatchObject({
      platform: "youtube",
      handle: "@thekoerneroffice",
    });
    expect(parseSource("youtube.com/channel/UCn4dfcINwD3_z41IDFPsFcA")).toMatchObject({
      platform: "youtube",
      url: "https://www.youtube.com/channel/UCn4dfcINwD3_z41IDFPsFcA",
    });
  });
  it("takes a handle X can't have as YouTube", () => {
    expect(parseSource("@thekoerneroffice")).toMatchObject({ platform: "youtube" });
  });
  it("refuses single posts, videos and other pages", () => {
    expect(parseSource("https://x.com/paulg/status/123")).toBeNull();
    expect(parseSource("https://x.com/home")).toBeNull();
    expect(parseSource("https://www.youtube.com/watch?v=abc")).toBeNull();
    expect(parseSource("https://example.com/paulg")).toBeNull();
    expect(parseSource("  ")).toBeNull();
  });
});

describe("scopes", () => {
  it("accepts latest counts, all, and past dates", () => {
    expect(validScope({ mode: "latest", count: 50 })).toEqual({ mode: "latest", count: 50 });
    expect(validScope({ mode: "latest", count: null })).toEqual({ mode: "latest", count: null });
    expect(validScope({ mode: "since", since: "2026-01-01" })).toEqual({
      mode: "since",
      since: "2026-01-01",
    });
  });
  it("refuses the rest", () => {
    expect(validScope({ mode: "latest", count: 0 })).toBeNull();
    expect(validScope({ mode: "latest", count: 5000 })).toBeNull();
    expect(validScope({ mode: "since", since: "2999-01-01" })).toBeNull();
    expect(validScope(null)).toBeNull();
  });
  it("caps what a scope reads", () => {
    expect(scopeLimit({ mode: "latest", count: 50 })).toBe(50);
    expect(scopeLimit({ mode: "latest", count: null })).toBe(1000);
  });
  it("estimates cost and time", () => {
    const e = estimate("youtube", 100);
    expect(e.items).toBe(100);
    expect(e.usd).toBeGreaterThan(0.4);
    expect(e.usd).toBeLessThan(1);
    expect(estimate("x", 1000).usd).toBeLessThan(1);
  });
});

describe("tweets", () => {
  it("builds the search", () => {
    expect(tweetSearch("paulg", { mode: "since", since: "2026-01-01" }, true)).toBe(
      "from:paulg since:2026-01-01 -filter:replies -filter:retweets",
    );
    expect(tweetSearch("paulg", { mode: "latest", count: 50 }, false)).toBe("from:paulg");
  });
  it("keeps the account's own posts once", () => {
    const rows = tweetRows(
      [
        {
          id: "1",
          fullText: "Hello",
          author: { userName: "PaulG" },
          likeCount: 5,
          createdAt: "Tue Dec 29 16:53:01 +0000 2026",
        },
        { id: "1", fullText: "Hello", author: { userName: "paulg" } },
        { id: "2", text: "A reply", isReply: true, author: { userName: "paulg" } },
        { id: "3", text: "Someone else", author: { userName: "other" } },
        { noResults: true },
      ],
      "paulg",
      true,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      item_id: "1",
      likes: 5,
      kind: "tweet",
      url: "https://x.com/paulg/status/1",
    });
    expect(rows[0].published_at).toBe("2026-12-29T16:53:01.000Z");
  });
});

describe("videos", () => {
  it("reads durations and relative dates", () => {
    expect(durationSeconds("54:26")).toBe(3266);
    expect(durationSeconds("1:02:03")).toBe(3723);
    expect(durationSeconds("live")).toBeNull();
    const now = Date.parse("2026-12-29T00:00:00Z");
    expect(approximateDate("2 days ago", now)).toBe("2026-12-27T00:00:00.000Z");
    expect(approximateDate("Streamed 1 week ago", now)).toBe("2026-12-22T00:00:00.000Z");
    expect(approximateDate(undefined, now)).toBeNull();
  });
  it("counts re-uploads once", () => {
    expect(titleKey("[NO ADS + EARLY ACCESS] Start a Cleaning Business")).toBe(
      titleKey("Start a Cleaning Business!"),
    );
    const { rows, duplicates } = videoRows([
      { id: "a", title: "Start a Cleaning Business", type: "video", duration: "10:00" },
      { id: "b", title: "[NO ADS + EARLY ACCESS] Start a Cleaning Business", type: "video" },
      { id: "c", title: "Another one", type: "video" },
      { id: "c", title: "Another one", type: "video" },
      { id: "d", title: "A short", type: "shorts" },
    ]);
    expect(rows.map((r) => r.item_id)).toEqual(["a", "c"]);
    expect(duplicates).toBe(1);
    expect(rows[0].duration_seconds).toBe(600);
  });
  it("reads a channel page", () => {
    const html = `<meta property="og:title" content="Chris &amp; Co"><meta property="og:image" content="https://yt3/a.jpg">`;
    expect(parseChannelPage(html)).toEqual({
      name: "Chris & Co",
      avatarUrl: "https://yt3/a.jpg",
      total: null,
    });
  });
});

describe("transcripts", () => {
  it("reads the scraper's True/False strings", () => {
    expect(transcriptText({ success: "True", non_timestamped: "words" })).toBe("words");
    expect(transcriptText({ success: "False", non_timestamped: "" })).toBeNull();
  });
  it("retries temporary misses only", () => {
    const ids = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"];
    expect(
      retryableMisses(ids, [
        { success: "True", video_id: "aaaaaaaaaaa", non_timestamped: "x" },
        {
          success: "False",
          url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
          is_permanent_error: "False",
        },
        {
          success: "False",
          url: "https://www.youtube.com/watch?v=ccccccccccc",
          is_permanent_error: "True",
        },
      ]),
    ).toEqual(["bbbbbbbbbbb", "ddddddddddd"]);
  });
});

describe("videoIdOf", () => {
  it("reads the common video links", () => {
    expect(videoIdOf("https://www.youtube.com/watch?v=oEqDr8Qe-Fk&is=abc")).toBe("oEqDr8Qe-Fk");
    expect(videoIdOf("https://youtu.be/wZYnJfL4c2Y")).toBe("wZYnJfL4c2Y");
    expect(videoIdOf("youtube.com/shorts/wZYnJfL4c2Y")).toBe("wZYnJfL4c2Y");
    expect(videoIdOf("https://www.youtube.com/@OpenAI")).toBeNull();
    expect(videoIdOf("https://x.com/paulg")).toBeNull();
  });
});

describe("resolveSource", () => {
  const answer = (body: unknown, ok = true) =>
    (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
  it("keeps accounts as they are, without asking YouTube", async () => {
    const f = vi.fn();
    expect((await resolveSource("@paulg", f as unknown as typeof fetch))?.platform).toBe("x");
    expect(f).not.toHaveBeenCalled();
  });
  it("turns a video into its channel", async () => {
    const s = await resolveSource(
      "https://youtu.be/wZYnJfL4c2Y",
      answer({ author_url: "https://www.youtube.com/@OpenAI" }),
    );
    expect(s).toEqual({
      platform: "youtube",
      handle: "@OpenAI",
      url: "https://www.youtube.com/@OpenAI",
    });
  });
  it("gives up quietly when YouTube says no", async () => {
    expect(await resolveSource("https://youtu.be/wZYnJfL4c2Y", answer({}, false))).toBeNull();
  });
});
