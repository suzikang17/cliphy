import { describe, it, expect, beforeEach, vi } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { makeDb, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// The background half of saving an article or a post: the bare link is
// already stored; this reads the page and fills the clip in.

let db: FakeDb;
let clip: Record<string, unknown> | null;
vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
const send = vi.fn();
type Handler = (ctx: unknown) => Promise<unknown>;
let onFailure: Handler;
vi.mock("../../lib/jobs.js", () => ({
  jobs: {
    define: (config: { onFailure?: Handler }, fn: Handler) => {
      if (config.onFailure) onFailure = config.onFailure;
      return fn;
    },
    send: (...a: unknown[]) => send(...a),
  },
}));
vi.mock("../../lib/logger.js", () => ({
  logger: { child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) },
}));
const extractWebClip = vi.fn();
const extractTweetClip = vi.fn();
vi.mock("../../services/extractors/web.js", () => ({
  extractWebClip: (...a: unknown[]) => extractWebClip(...a),
}));
vi.mock("../../services/extractors/tweet.js", () => ({
  extractTweetClip: (...a: unknown[]) => extractTweetClip(...a),
}));

const fetchThread = vi.fn();
vi.mock("../../services/extractors/reddit.js", async (orig) => ({
  ...(await orig<typeof import("../../services/extractors/reddit.js")>()),
  fetchThread: (...a: unknown[]) => fetchThread(...a),
}));

const { extractClip, sweepStuckExtracts } = await import("../extract-clip.js");
const run = (data: Record<string, unknown> = {}) =>
  (extractClip as unknown as Handler)({
    event: { data: { clipId: "c1", ...data } },
    step: { run: async (_name: string, fn: () => Promise<unknown>) => fn() },
  });
const updates = () => db.ops.filter((o) => o.action === "update");

beforeEach(() => {
  layer("unit");
  epic("Ingest");
  feature("Extract Worker");
  vi.clearAllMocks();
  clip = {
    id: "c1",
    source_type: "web",
    source_url: "https://example.com/post",
    status: "processing",
  };
  db = makeDb((op: Op) => (op.action === "select" ? { data: clip } : { data: null }));
  extractWebClip.mockResolvedValue({
    kind: "article",
    title: "A real title",
    siteName: "Example",
    heroImageUrl: "https://example.com/hero.jpg",
    excerpt: "Opening words",
    content: "The whole article.",
    readingTimeMin: 3,
  });
  extractTweetClip.mockResolvedValue({
    text: "A long post, in full.",
    author: { name: "Pat", handle: "pat", avatarUrl: "https://pbs.test/pat.jpg" },
    media: [],
    quotedTweet: null,
    threadTweetIds: ["111", "112"],
    threadTruncated: false,
    heroImageUrl: undefined,
  });
});

describe("a Reddit thread", () => {
  beforeEach(() => {
    clip = {
      id: "c1",
      user_id: "u1",
      source_type: "web",
      source_url: "https://www.reddit.com/r/Pottery/comments/abc123/x/",
      status: "processing",
    };
    fetchThread.mockResolvedValue({
      title: "Which kiln?",
      text: "Small garage.",
      author: "claypot",
      subreddit: "Pottery",
      score: 4,
      commentCount: 1,
      publishedAt: null,
      imageUrl: null,
      comments: [{ author: "d", score: 2, depth: 0, text: "Buy used" }],
    });
  });
  it("is read with its comments, not as a page", async () => {
    db = makeDb((op: Op) => (op.single ? { data: clip } : { data: null, count: 1 }));
    expect(await run()).toEqual({ clipId: "c1", status: "completed" });
    expect(extractWebClip).not.toHaveBeenCalled();
    expect(updates()[0].payload).toMatchObject({
      video_title: "Which kiln?",
      content: "Small garage.\n\nu/d · 2 points\nBuy used",
      source_metadata: { kind: "reddit", siteName: "r/Pottery" },
    });
  });
  it("a comment is all there already: nothing is read, and its text stays", async () => {
    clip = { ...clip, source_url: "https://www.reddit.com/r/Pottery/comments/abc123/x/k9x/" };
    db = makeDb((op: Op) => (op.single ? { data: clip } : { data: null, count: 99 }));
    expect(await run({ keep: true })).toEqual({ clipId: "c1", status: "completed" });
    expect(fetchThread).not.toHaveBeenCalled();
    expect(updates()).toEqual([]);
  });
  it("stops at thirty a day for one person: each costs money", async () => {
    db = makeDb((op: Op) => (op.single ? { data: clip } : { data: null, count: 31 }));
    await expect(run()).rejects.toMatchObject({ name: "NonRetriableError" });
    expect(fetchThread).not.toHaveBeenCalled();
  });
});

describe("extract-clip", () => {
  it("reads an article, fills the clip in, and asks for its summary and tags", async () => {
    expect(await run()).toEqual({ clipId: "c1", status: "completed" });
    expect(extractWebClip).toHaveBeenCalledWith("https://example.com/post");
    const [write] = updates();
    expect(write.payload).toMatchObject({
      status: "completed",
      video_title: "A real title",
      content: "The whole article.",
      excerpt: "Opening words",
      hero_image_url: "https://example.com/hero.jpg",
      source_metadata: { siteName: "Example", readingTimeMin: 3, kind: "article" },
    });
    // Only a clip still waiting is written, so a late retry cannot undo an edit.
    expect(write.filters).toContainEqual(["eq", "status", "processing"]);
    expect(send).toHaveBeenCalledWith({ name: "clip/embed.requested", data: { clipId: "c1" } });
  });

  it("reads a post with its author and thread", async () => {
    clip = { ...clip, source_type: "tweet", source_url: "https://x.com/pat/status/111" };
    await run();
    expect(updates()[0].payload).toMatchObject({
      status: "completed",
      video_title: "Pat (@pat)",
      author: "pat",
      content: "A long post, in full.",
      source_metadata: { handle: "pat", threadTweetIds: ["111", "112"], threadTruncated: false },
    });
  });

  it("leaves a clip alone that is no longer waiting", async () => {
    clip = { ...clip, status: "completed" };
    expect(await run()).toEqual({ clipId: "c1", status: "skipped" });
    expect(extractWebClip).not.toHaveBeenCalled();
    expect(updates()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("throws when the page cannot be read, so the job is tried again", async () => {
    extractWebClip.mockRejectedValue(new Error("fetch failed: 503"));
    await expect(run()).rejects.toThrow("503");
    expect(updates()).toEqual([]);
  });

  it("marks the clip failed, with the reason, once every try has failed", async () => {
    await onFailure({
      event: {
        data: { event: { data: { clipId: "c1" } }, error: { message: "fetch failed: 503" } },
      },
    });
    const [write] = updates();
    expect(write.payload).toEqual({ status: "failed", error_message: "fetch failed: 503" });
    expect(write.filters).toContainEqual(["eq", "id", "c1"]);
  });
});

describe("a map's post, opened (keep)", () => {
  beforeEach(() => {
    clip = { ...clip, source_type: "tweet", source_url: "https://x.com/pat/status/111" };
  });

  it("fills in what it read and leaves the clip processing until it has its summary", async () => {
    extractTweetClip.mockResolvedValue({
      text: "",
      author: { name: "Pat", handle: "pat" },
      media: [],
    });
    expect(await run({ keep: true })).toEqual({ clipId: "c1", status: "completed" });
    const [write] = updates();
    expect(write.payload).toMatchObject({ author: "pat" });
    // Nothing the map found is emptied, and it does not look finished yet.
    for (const col of ["content", "excerpt", "hero_image_url", "status"]) {
      expect(write.payload).not.toHaveProperty(col);
    }
    expect(send).toHaveBeenCalledWith({
      name: "clip/embed.requested",
      data: { clipId: "c1", finish: true },
    });
  });

  it("a read that failed every time keeps the text and summarizes that", async () => {
    await onFailure({
      event: {
        data: { event: { data: { clipId: "c1", keep: true } }, error: { message: "503" } },
      },
    });
    expect(updates()).toEqual([]);
    expect(send).toHaveBeenCalledWith({
      name: "clip/embed.requested",
      data: { clipId: "c1", finish: true },
    });
  });
});

describe("sweep-stuck-extracts", () => {
  const sweep = () =>
    (sweepStuckExtracts as unknown as Handler)({
      step: { run: async (_name: string, fn: () => Promise<unknown>) => fn() },
    });
  // The list of waiting clips is the one query that is not .single().
  const withWaiting = (ids: string[]) => {
    db = makeDb((op: Op) =>
      op.action !== "select"
        ? { data: null }
        : op.single
          ? { data: clip }
          : { data: ids.map((id) => ({ id })) },
    );
  };

  it("reads a link left waiting, fills it in, and asks for its summary", async () => {
    withWaiting(["c1"]);
    expect(await sweep()).toEqual({ found: 1, read: 1, failed: 0 });
    const [list] = db.ops;
    expect(list.filters).toContainEqual(["eq", "status", "processing"]);
    expect(list.filters).toContainEqual(["in", "source_type", ["web", "tweet"]]);
    expect(list.filters.some(([m, c]) => m === "lt" && c === "updated_at")).toBe(true);
    expect(updates()[0].payload).toMatchObject({
      status: "completed",
      video_title: "A real title",
    });
    expect(send).toHaveBeenCalledWith({ name: "clip/embed.requested", data: { clipId: "c1" } });
  });

  it("marks a link that cannot be read failed, with the reason, so it is not tried forever", async () => {
    withWaiting(["c1"]);
    extractWebClip.mockRejectedValue(new Error("fetch failed: 404"));
    expect(await sweep()).toEqual({ found: 1, read: 0, failed: 1 });
    const [write] = updates();
    expect(write.payload).toEqual({ status: "failed", error_message: "fetch failed: 404" });
    expect(write.filters).toContainEqual(["eq", "status", "processing"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("a map's post that cannot be read keeps its text and goes on to its summary", async () => {
    db = makeDb((op: Op) =>
      op.action === "select"
        ? { data: op.single ? clip : [{ id: "c1", content: "what the map read" }] }
        : { data: null },
    );
    extractWebClip.mockRejectedValue(new Error("fetch failed: 404"));
    expect(await sweep()).toEqual({ found: 1, read: 1, failed: 0 });
    expect(updates()).toEqual([]);
    expect(send).toHaveBeenCalledWith({
      name: "clip/embed.requested",
      data: { clipId: "c1", finish: true },
    });
  });

  it("does nothing when nothing is waiting", async () => {
    withWaiting([]);
    expect(await sweep()).toEqual({ found: 0, read: 0, failed: 0 });
    expect(updates()).toEqual([]);
  });
});
