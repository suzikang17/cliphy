import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { AccountMap, MapIdea, MapItem } from "@cliphy/shared";
import {
  avatarColor,
  mapSourceOf,
  compactCount,
  estimateLine,
  formatDuration,
  ideaShare,
  initials,
  isIsoDate,
  itemLabel,
  itemMeta,
  looksLikeSource,
  mapAgainSource,
  mapCountLabel,
  mapMetaLine,
  mapSettled,
  needsPro,
  progressLine,
  scopeFromChoice,
  shortDate,
  splitIdeas,
  startWithItems,
} from "../maps";

function map(over: Partial<AccountMap> = {}): AccountMap {
  return {
    id: "m1",
    platform: "youtube",
    handle: "thekoerneroffice",
    name: "Chris Koerner",
    avatarUrl: null,
    url: "https://youtube.com/@thekoerneroffice",
    scope: { mode: "latest", count: 50 },
    skipReplies: true,
    status: "ready",
    progress: null,
    error: null,
    itemCount: 37,
    duplicateCount: 0,
    thesis: null,
    ideas: [],
    createdAt: "2026-12-29T10:00:00Z",
    readyAt: "2026-12-29T10:05:00Z",
    followed: false,
    checkedAt: null,
    newCount: 0,
    ...over,
  };
}

function idea(over: Partial<MapIdea> = {}): MapIdea {
  return {
    key: "i1",
    title: "Selling to local businesses",
    point: "Shops pay monthly.",
    mainPoints: [],
    itemCount: 10,
    aside: false,
    startWith: [],
    tryIt: null,
    ...over,
  };
}

function item(over: Partial<MapItem> = {}): MapItem {
  return {
    id: "v1",
    kind: "video",
    url: "https://youtube.com/watch?v=v1",
    title: "A video",
    text: "",
    publishedAt: "2026-03-01T00:00:00Z",
    likes: null,
    views: null,
    durationSeconds: null,
    thumbnailUrl: null,
    ideaKey: "i1",
    ...over,
  };
}

describe("maps", () => {
  beforeEach(async () => {
    await layer("unit");
    await epic("Maps");
    await feature("Account maps");
  });

  it("takes an X account or a YouTube channel, not one post or video", () => {
    for (const ok of [
      "@paulg",
      "paulg",
      "x.com/paulg",
      "https://x.com/paulg",
      "https://twitter.com/paulg/",
      "https://mobile.twitter.com/paulg",
      "youtube.com/@thekoerneroffice",
      "https://www.youtube.com/@thekoerneroffice/videos",
      "https://m.youtube.com/@thekoerneroffice",
      "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv",
      "https://www.youtube.com/c/SomeName",
      "https://youtube.com/user/someone",
    ]) {
      expect(looksLikeSource(ok), ok).toBe(true);
    }
    for (const no of [
      "",
      "  ",
      "pg",
      "paul graham",
      "https://x.com/paulg/status/123456",
      "https://x.com/home",
      "https://x.com/i/bookmarks",
      "https://youtube.com/watch?v=abc123",
      "https://youtu.be/abc123",
      "https://www.youtube.com/shorts/abc123",
      "https://youtube.com/@someone/community/extra",
      "https://example.com/paulg",
    ]) {
      expect(looksLikeSource(no), no).toBe(false);
    }
  });

  it("counts videos or posts", () => {
    expect(mapCountLabel(map())).toBe("37 videos");
    expect(mapCountLabel(map({ platform: "x", itemCount: 568 }))).toBe("568 posts");
    expect(mapCountLabel(map({ itemCount: 1 }))).toBe("1 video");
  });

  it("gives an idea's share of the map, 0 to 1", () => {
    expect(ideaShare(idea({ itemCount: 10 }), map({ itemCount: 40 }))).toBe(0.25);
    expect(ideaShare(idea({ itemCount: 10 }), map({ itemCount: 0 }))).toBe(0);
    expect(ideaShare(idea({ itemCount: 50 }), map({ itemCount: 40 }))).toBe(1);
  });

  it("says where a map is", () => {
    expect(progressLine(map())).toBeNull();
    expect(progressLine(map({ status: "failed", error: "No such channel" }))).toBe(
      "No such channel",
    );
    expect(progressLine(map({ status: "failed" }))).toBe("Error");
    expect(progressLine(map({ status: "reading", progress: "Reading 40 of 100" }))).toBe(
      "Reading 40 of 100",
    );
    expect(progressLine(map({ status: "fetching", platform: "x" }))).toBe("Getting the posts");
    expect(mapSettled(map({ status: "grouping" }))).toBe(false);
    expect(mapSettled(map({ status: "failed" }))).toBe(true);
  });

  it("turns the How much choice into a scope", () => {
    expect(scopeFromChoice({ mode: "latest", count: 100 })).toEqual({ mode: "latest", count: 100 });
    expect(scopeFromChoice({ mode: "latest", count: "all" })).toEqual({
      mode: "latest",
      count: null,
    });
    expect(scopeFromChoice({ mode: "since", date: "2025-01-31" })).toEqual({
      mode: "since",
      since: "2025-01-31",
    });
    expect(scopeFromChoice({ mode: "since", date: "2025-02-30" })).toBeNull();
    expect(scopeFromChoice({ mode: "since", date: "2025-1-3" })).toBeNull();
    expect(isIsoDate("2024-02-29")).toBe(true);
  });

  it("writes the estimate", () => {
    expect(estimateLine({ items: 100, usd: 0.4, minutes: 3 }, "youtube")).toBe(
      "About $0.40 and 3 minutes for 100 videos",
    );
    expect(estimateLine({ items: 1, usd: 12.3, minutes: 1 }, "x")).toBe(
      "About $12 and 1 minute for 1 post",
    );
  });

  it("writes dates short", () => {
    const now = new Date(2026, 11, 29, 15);
    expect(shortDate(new Date(2026, 11, 29, 9).toISOString(), now)).toBe("today");
    expect(shortDate(new Date(2026, 11, 28, 23).toISOString(), now)).toBe("yesterday");
    expect(shortDate(new Date(2026, 2, 4).toISOString(), now)).toBe("Mar 4");
    expect(shortDate(new Date(2025, 2, 4).toISOString(), now)).toBe("Mar 4, 2025");
    expect(shortDate(null, now)).toBe("");
    const ready = map({ readyAt: new Date(2026, 11, 29, 9).toISOString() });
    expect(mapMetaLine(ready, now)).toBe("37 videos · mapped today");
    expect(
      mapMetaLine(map({ platform: "x", handle: "paulg", itemCount: 568, status: "grouping" }), now),
    ).toBe("@paulg · 568 posts");
  });

  it("writes counts and lengths short", () => {
    expect(compactCount(950)).toBe("950");
    expect(compactCount(7500)).toBe("7.5K");
    expect(compactCount(371_000)).toBe("371K");
    expect(compactCount(1_200_000)).toBe("1.2M");
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(3000)).toBe("50 min");
    expect(formatDuration(3900)).toBe("1 h 5 min");
    expect(itemMeta(item({ views: 371_000, durationSeconds: 3000 }))).toBe("371K views · 50 min");
    expect(itemMeta(item({ kind: "tweet", likes: 7500 }))).toBe("7.5K likes · 2026");
  });

  it("puts off-topic ideas last and finds what to start with", () => {
    const ideas = [idea({ key: "a", aside: true }), idea({ key: "b" }), idea({ key: "c" })];
    const { main, aside } = splitIdeas(ideas);
    expect(main.map((i) => i.key)).toEqual(["b", "c"]);
    expect(aside.map((i) => i.key)).toEqual(["a"]);
    const picks = startWithItems(
      idea({
        startWith: [
          { id: "v2", why: "pricing" },
          { id: "gone", why: "x" },
          { id: "v1", why: "clearest" },
        ],
      }),
      [item({ id: "v1" }), item({ id: "v2" })],
    );
    expect(picks.map((p) => [p.item.id, p.why])).toEqual([
      ["v2", "pricing"],
      ["v1", "clearest"],
    ]);
  });

  it("makes initials, a steady colour, and tells a Pro refusal", () => {
    expect(initials("Chris Koerner", "x")).toBe("CK");
    expect(initials("Cher", "x")).toBe("CH");
    expect(initials(null, "@paulg")).toBe("PA");
    expect(avatarColor("paulg")).toBe(avatarColor("paulg"));
    expect(needsPro(Object.assign(new Error("Pro only"), { status: 402 }))).toBe(true);
    expect(needsPro(Object.assign(new Error("Forbidden"), { status: 403 }))).toBe(false);
    expect(needsPro(Object.assign(new Error("boom"), { status: 500 }))).toBe(false);
    expect(needsPro(Object.assign(new Error("x"), { name: "ProRequiredError" }))).toBe(true);
    expect(needsPro(undefined)).toBe(false);
  });
});

describe("mapSourceOf", () => {
  it("maps a post's author", () => {
    expect(mapSourceOf({ sourceType: "tweet", sourceMetadata: { handle: "paulg" } })).toEqual({
      source: "@paulg",
      label: "Map @paulg",
    });
    expect(mapSourceOf({ sourceType: "tweet", sourceMetadata: { handle: "@sama" } })?.source).toBe(
      "@sama",
    );
  });
  it("maps a video's channel by the video's link", () => {
    expect(
      mapSourceOf({
        sourceType: "youtube",
        videoId: "oEqDr8Qe-Fk",
        videoChannel: "The Japanese Method",
      }),
    ).toEqual({
      source: "https://www.youtube.com/watch?v=oEqDr8Qe-Fk",
      label: "Map The Japanese Method",
    });
    expect(mapSourceOf({ sourceType: "youtube", videoId: "oEqDr8Qe-Fk" })?.label).toBe(
      "Map this channel",
    );
  });
  it("offers nothing for other clips or odd handles", () => {
    expect(mapSourceOf({ sourceType: "web" })).toBeNull();
    expect(mapSourceOf({ sourceType: "tweet", sourceMetadata: {} })).toBeNull();
    expect(
      mapSourceOf({ sourceType: "tweet", sourceMetadata: { handle: "not a handle" } }),
    ).toBeNull();
  });
});

describe("looksLikeSource with a video", () => {
  it("takes one YouTube video, whose channel the server maps", () => {
    expect(looksLikeSource("https://www.youtube.com/watch?v=oEqDr8Qe-Fk")).toBe(true);
    expect(looksLikeSource("https://youtu.be/wZYnJfL4c2Y")).toBe(true);
    expect(looksLikeSource("youtube.com/shorts/wZYnJfL4c2Y")).toBe(true);
    expect(looksLikeSource("https://x.com/paulg/status/1")).toBe(false);
  });
});

describe("mapAgainSource", () => {
  it("fills the sheet with the same account, X by its handle and YouTube by its link", () => {
    expect(
      mapAgainSource(map({ platform: "x", handle: "maren", url: "https://x.com/maren" })),
    ).toBe("@maren");
    for (const url of [
      "https://www.youtube.com/@alder.house",
      "https://www.youtube.com/channel/UCn4dfcINwD3_z41IDFPsFcA",
      "https://www.youtube.com/c/alderhouse",
      "https://www.youtube.com/user/alderhouse",
    ]) {
      const source = mapAgainSource(map({ platform: "youtube", url }));
      expect(source).toBe(url);
      expect(looksLikeSource(source)).toBe(true);
    }
  });
});

describe("a Reddit user", () => {
  it("is known by name or profile, and a thread is not one", () => {
    for (const s of ["u/maren_h", "https://www.reddit.com/user/maren_h/", "reddit.com/u/maren_h"])
      expect([s, looksLikeSource(s)]).toEqual([s, true]);
    expect(looksLikeSource("https://www.reddit.com/r/Pottery/")).toBe(false);
    expect(looksLikeSource("https://www.reddit.com/r/Pottery/comments/a1/x/")).toBe(false);
  });
  it("counts posts and comments together", () => {
    const m = map({ platform: "reddit", handle: "maren_h", itemCount: 100 });
    expect(mapCountLabel(m)).toBe("100 posts and comments");
    expect(mapMetaLine(m)).toMatch(/^u\/maren_h · 100 posts and comments/);
    expect(mapAgainSource(m)).toBe("u/maren_h");
  });
  const item = (over: object) =>
    ({
      id: "t3_a",
      kind: "post",
      url: "https://www.reddit.com/r/Pottery/comments/a/x/",
      title: "Which kiln?",
      text: "",
      likes: 1200,
      publishedAt: null,
      ...over,
    }) as MapItem;
  it("says which each one is", () => {
    expect(itemLabel(item({}))).toBe("Post in r/Pottery");
    expect(itemLabel(item({ kind: "comment", title: "Comment on “Which kiln?”" }))).toBe(
      "Comment on “Which kiln?”",
    );
    expect(itemLabel(item({ kind: "tweet", title: null }))).toBeNull();
    expect(itemMeta(item({}))).toBe("1.2K points");
  });
  it("a saved thread offers to map who wrote it", () => {
    const clip = { sourceType: "web", sourceUrl: item({}).url, author: "maren_h" };
    expect(mapSourceOf(clip)).toEqual({ source: "u/maren_h", label: "Map u/maren_h" });
    expect(mapSourceOf({ ...clip, author: "[deleted]" })).toBeNull();
    expect(mapSourceOf({ ...clip, sourceUrl: "https://example.com" })).toBeNull();
  });
});
