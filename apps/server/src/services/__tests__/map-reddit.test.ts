import { describe, expect, it } from "vitest";
import { redditRows, type RedditItem } from "../map-reddit.js";
import { parseSource, profileFor } from "../map-sources.js";

const post = (over: Partial<RedditItem> = {}): RedditItem => ({
  _status: "found",
  name: "t3_abc",
  title: "Which kiln &amp; why",
  selftext: "I fire twice a month.",
  permalink: "/r/Pottery/comments/abc/which_kiln/",
  url: "https://www.reddit.com/r/Pottery/comments/abc/which_kiln/",
  score: 12,
  createdAt: "2026-12-30T10:00:00Z",
  ...over,
});
const comment = (over: Partial<RedditItem> = {}): RedditItem => ({
  _status: "found",
  name: "t1_k9x",
  body: "Buy used.",
  link_title: "First kiln?",
  permalink: "/r/Pottery/comments/zzz/first_kiln/k9x/",
  score: 40,
  createdAt: "2026-12-29T10:00:00Z",
  ...over,
});

describe("redditRows", () => {
  it("a post keeps its title and text; a comment says what it answers", () => {
    expect(redditRows([post(), comment()])).toMatchObject([
      {
        item_id: "t3_abc",
        kind: "post",
        title: "Which kiln & why",
        text: "I fire twice a month.",
        url: "https://www.reddit.com/r/Pottery/comments/abc/which_kiln/",
        likes: 12,
        published_at: "2026-12-30T10:00:00.000Z",
      },
      { item_id: "t1_k9x", kind: "comment", title: "Comment on “First kiln?”", text: "Buy used." },
    ]);
  });
  it("leaves out what was removed or deleted, repeats, and rows that are only a status", () => {
    const rows = redditRows([
      post(),
      post(),
      post({ name: "t3_b", removed_by_category: "moderator" }),
      post({ name: "t3_c", selftext: "[removed]" }),
      comment({ body: "[deleted]" }),
      { _status: "unavailable" },
    ]);
    expect(rows.map((r) => r.item_id)).toEqual(["t3_abc"]);
  });
  it("a picture post has its picture, and no text", () => {
    const [row] = redditRows([post({ selftext: "", url: "https://i.redd.it/a.jpg" })]);
    expect(row).toMatchObject({ text: "", thumbnail_url: "https://i.redd.it/a.jpg" });
  });
});

it("parseSource knows a Reddit user in every form, and not a subreddit or a thread", () => {
  const user = {
    platform: "reddit",
    handle: "maren_h",
    url: "https://www.reddit.com/user/maren_h/",
  };
  for (const s of [
    "u/maren_h",
    "/u/maren_h/",
    "https://www.reddit.com/user/maren_h/",
    "https://old.reddit.com/u/maren_h?utm_source=share",
    "reddit.com/user/maren_h/comments/",
    "https://www.reddit.com/u/maren_h/s/QwErTy",
  ])
    expect([s, parseSource(s)]).toEqual([s, user]);
  expect(parseSource("https://www.reddit.com/r/Pottery/")).toBeNull();
  expect(parseSource("https://www.reddit.com/r/Pottery/comments/abc/x/")).toBeNull();
  expect(parseSource("https://www.reddit.com/user/maren_h/comments/abc/x/")).toBeNull();
  expect(parseSource("@maren_h")?.platform).toBe("x");
});

it("a Reddit user's name is their handle, so nothing writes them with an @", async () => {
  const source = parseSource("u/maren_h")!;
  expect(await profileFor(source)).toEqual({ name: "maren_h", avatarUrl: null, total: null });
});
