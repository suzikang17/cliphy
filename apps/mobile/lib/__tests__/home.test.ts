import { describe, expect, it } from "vitest";
import type { AccountMap, LibraryTopic, Summary } from "@cliphy/shared";
import {
  addRecent,
  clipGroups,
  clipQuery,
  fillsFrame,
  findIdeas,
  findTopics,
  nextCompact,
  oneEach,
  pastedLink,
  rowPicture,
} from "../home";

const clip = (id: string, at: string) =>
  ({ id, createdAt: at, savedAt: at, sourceType: "web", tags: [] }) as unknown as Summary;
const map = (id: string, over: Partial<AccountMap> = {}) =>
  ({
    id,
    platform: "x",
    handle: "marenholt",
    name: "Maren Holt",
    status: "ready",
    createdAt: "2026-12-01T00:00:00Z",
    ideas: [],
    ...over,
  }) as unknown as AccountMap;
const idea = (key: string, title: string, over = {}) => ({
  key,
  title,
  point: "",
  mainPoints: [],
  itemCount: 3,
  aside: false,
  startWith: [],
  tryIt: null,
  ...over,
});

describe("clipGroups", () => {
  const now = new Date(2026, 11, 31, 12);
  const at = (y: number, m: number, d: number) => new Date(y, m, d, 9).toISOString();
  it("puts clips under today, this week, then their month", () => {
    const groups = clipGroups(
      [
        clip("a", at(2026, 11, 31)),
        clip("b", at(2026, 11, 28)),
        clip("c", at(2026, 11, 3)),
        clip("d", at(2025, 10, 3)),
      ],
      now,
    );
    expect(groups.map((g) => [g.title, g.clips.map((c) => c.id)])).toEqual([
      ["Today", ["a"]],
      ["This week", ["b"]],
      ["Earlier in December", ["c"]],
      ["November 2025", ["d"]],
    ]);
  });
  it("goes by when a clip was saved, not when a map first made it", () => {
    const saved = { ...clip("a", at(2026, 10, 1)), savedAt: at(2026, 11, 31) } as Summary;
    expect(clipGroups([saved], now)[0].title).toBe("Today");
  });
});

describe("clipQuery", () => {
  it("asks the server for one source, or for unread clips", () => {
    expect(clipQuery("all")).toEqual({});
    expect(clipQuery("unread")).toEqual({ unread: true });
    expect(clipQuery("x")).toEqual({ source: "tweet" });
    expect(clipQuery("articles")).toEqual({ source: "web" });
    expect(clipQuery("reddit")).toEqual({ source: "reddit" });
    expect(clipQuery("idea")).toEqual({ category: "idea" });
  });
});

describe("findIdeas", () => {
  const maps = [
    map("1", {
      ideas: [
        idea("i1", "Price in public", { mainPoints: ["Show one real number"] }),
        idea("i2", "Sell one thing"),
      ],
    }),
  ];
  it("finds an idea by any of its words, all of them needed", () => {
    expect(findIdeas(maps, "pric").map((h) => h.idea?.key)).toEqual(["i1"]);
    expect(findIdeas(maps, "real price").map((h) => h.idea?.key)).toEqual(["i1"]);
    expect(findIdeas(maps, "price garden")).toEqual([]);
  });
  it("finds a creator by name or handle, once and not once per idea", () => {
    expect(findIdeas(maps, "maren").map((h) => [h.map.id, h.idea])).toEqual([["1", null]]);
    expect(findIdeas(maps, "@marenholt")).toHaveLength(1);
  });
  it("finds nothing for blanks", () => expect(findIdeas(maps, "  ")).toEqual([]));
});

describe("oneEach", () => {
  it("keeps the newest finished map of an account mapped twice", () => {
    const maps = [
      map("running", { status: "fetching", createdAt: "2026-12-31T00:00:00Z" }),
      map("new", { createdAt: "2026-12-30T00:00:00Z" }),
      map("old"),
      map("other", { handle: "alder" }),
    ];
    expect(oneEach(maps).map((m) => m.id)).toEqual(["new", "other"]);
  });
  it("shows a first map while it is still being made", () => {
    expect(oneEach([map("a", { status: "fetching" })]).map((m) => m.id)).toEqual(["a"]);
  });
});

it("findTopics matches a topic's title or summary", () => {
  const topics = [
    { key: "a", title: "Pricing", summary: "" },
    { key: "b", title: "Planning", summary: "Weekly reviews" },
  ] as LibraryTopic[];
  expect(findTopics(topics, "week").map((t) => t.key)).toEqual(["b"]);
});

describe("pastedLink", () => {
  it("knows a link from words", () => {
    expect(pastedLink("https://example.com/a")).toEqual({
      url: "https://example.com/a",
      creator: null,
    });
    expect(pastedLink("pricing pages")).toBeNull();
  });
  it("offers an account, by its page or its @name", () => {
    expect(pastedLink("https://x.com/marenholt")?.creator).toBe("https://x.com/marenholt");
    expect(pastedLink("@marenholt")).toEqual({ url: null, creator: "@marenholt" });
    expect(pastedLink("u/marenholt")).toEqual({ url: null, creator: "u/marenholt" });
  });
});

it("nextCompact shrinks the bar going down and grows it going up or at the top", () => {
  expect(nextCompact(false, 200, 150)).toBe(true);
  expect(nextCompact(true, 150, 200)).toBe(false);
  expect(nextCompact(true, 5, 0)).toBe(false);
  expect(nextCompact(true, 201, 200)).toBe(true);
});

it("addRecent puts a search first, once, and keeps six", () => {
  expect(addRecent(["a", "Pricing"], " pricing ")).toEqual(["pricing", "a"]);
  expect(addRecent(["1", "2", "3", "4", "5", "6"], "7")).toHaveLength(6);
  expect(addRecent(["a"], " ")).toEqual(["a"]);
});

describe("rowPicture", () => {
  it("is the clip's own picture, else a post's photo, else its author's face", () => {
    const tweet = (sourceMetadata: object) =>
      ({ ...clip("a", "2026-12-01"), sourceType: "tweet", sourceMetadata }) as Summary;
    expect(rowPicture({ ...clip("a", ""), heroImageUrl: "https://e.com/a.jpg" })).toBe(
      "https://e.com/a.jpg",
    );
    expect(
      rowPicture(
        tweet({ avatarUrl: "https://e.com/me.jpg", media: [{ url: "https://e.com/p.jpg" }] }),
      ),
    ).toBe("https://e.com/p.jpg");
    expect(rowPicture(tweet({ avatarUrl: "https://e.com/me.jpg" }))).toBe("https://e.com/me.jpg");
    expect(rowPicture(tweet({ avatarUrl: 3 }))).toBeNull();
  });
});

it("a picture close to the frame's shape fills it; any other is shown whole", () => {
  const frame = { width: 88, height: 50 };
  expect(fillsFrame({ width: 320, height: 180 }, frame)).toBe(true); // a video
  expect(fillsFrame({ width: 1200, height: 630 }, frame)).toBe(true); // an article's
  expect(fillsFrame({ width: 800, height: 600 }, frame)).toBe(false);
  expect(fillsFrame({ width: 600, height: 900 }, frame)).toBe(false);
  expect(fillsFrame({ width: 0, height: 0 }, frame)).toBe(false);
});
