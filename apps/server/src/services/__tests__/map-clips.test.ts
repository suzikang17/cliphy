import { beforeEach, describe, expect, it, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import { makeDb, type FakeDb, type Op } from "../../test/fakeSupabase.js";
import type { ItemRow, ScrapedTweet, ScrapedVideo } from "../map-sources.js";

// What a map finds is stored as clips that stay out of the Library (ADR 0080).

type Row = Record<string, unknown>;
let db: FakeDb;
let tables: Record<string, Row[]>;
/** Runs once, just before the next clips insert: another map getting there first. */
let race: (() => void) | null;
let nextId: number;

vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
type Handler = (ctx: unknown) => Promise<unknown>;
vi.mock("../../lib/jobs.js", () => ({
  NonRetriableError: class extends Error {},
  jobs: { define: (_c: unknown, fn: Handler) => fn, send: vi.fn() },
}));
const startRun = vi.fn();
const datasets: Record<string, unknown[]> = {};
vi.mock("../apify.js", () => ({
  ACTORS: {
    tweets: "tweets",
    channelVideos: "videos",
    transcripts: "transcripts",
    redditUser: "reddit",
    redditProfile: "profile",
  },
  waitRun: vi.fn(async (id: string) => ({ id, status: "SUCCEEDED", usd: 0, datasetId: id })),
  startRun: (...a: unknown[]) => startRun(...a),
  getRun: vi.fn(),
  runFinished: () => true,
  datasetItems: vi.fn(async (id: string) => datasets[id] ?? []),
}));
/** What was stored each time a note was asked for. */
const storedAtNote: (string | null)[][] = [];
const videoNote = vi.fn();
vi.mock("../map-ai.js", () => ({
  videoNote: (...a: unknown[]) => videoNote(...a),
  groupAccount: vi.fn(async () => ({
    ideas: [],
    thesis: "t",
    startRefs: new Map(),
    assignment: new Map(),
  })),
}));
const readThread = vi.fn();
vi.mock("../map-threads.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  readThread: (id: string) => readThread(id),
}));

const { heldTranscripts, keepTranscripts, linkClips, timedTranscript } =
  await import("../map-clips.js");
const { buildMap } = await import("../../functions/build-map.js");

const fits = (op: Op) => (row: Row) =>
  op.filters.every(([m, col, val]) => {
    const has = row[col] ?? null;
    if (m === "eq" || m === "is") return has === val;
    if (m === "in") return (val as unknown[]).includes(has);
    if (m === "not") return has !== null;
    if (m === "or") return row.transcript_language == null || row.transcript_language === "en";
    return true;
  });

beforeEach(() => {
  layer("unit");
  epic("Maps");
  feature("Map items are clips");
  vi.clearAllMocks();
  storedAtNote.length = 0;
  for (const id of Object.keys(datasets)) delete datasets[id];
  race = null;
  nextId = 1;
  tables = {
    clips: [],
    account_map_items: [],
    account_maps: [],
    user_settings: [{ user_id: "u1", summary_language: "ko" }],
  };
  db = makeDb((op) => {
    const rows = (tables[op.table] ??= []);
    if (op.action === "insert") {
      race?.();
      race = null;
      const added = [op.payload].flat() as Row[];
      const taken = (r: Row) =>
        tables.clips.some((c) => c.external_id === r.external_id && c.saved_at === null);
      if (added.some(taken)) return { error: { code: "23505", message: "duplicate key" } };
      const made = added.map((r) => ({ id: `new-${nextId++}`, ...r }));
      rows.push(...made);
      return { data: made };
    }
    if (op.action === "upsert") {
      for (const r of [op.payload].flat() as Row[]) {
        const same = rows.find((x) => x.map_id === r.map_id && x.item_id === r.item_id);
        if (same) Object.assign(same, r);
        else rows.push({ ...r });
      }
      return {};
    }
    const found = rows.filter(fits(op));
    if (op.action === "update") for (const r of found) Object.assign(r, op.payload);
    if (op.action === "delete") tables[op.table] = rows.filter((r) => !found.includes(r));
    // Saved first, as the query asks.
    if (op.orderedBy[0] === "saved_at") {
      found.sort((a, b) => String(b.saved_at ?? "").localeCompare(String(a.saved_at ?? "")));
    }
    return op.single
      ? { data: found[0] ?? null }
      : { data: found.map((r) => ({ ...r })), count: found.length };
  });
  videoNote.mockImplementation(async () => {
    storedAtNote.push(tables.clips.map((c) => (c.transcript as string | null) ?? null));
    return "a note";
  });
  startRun.mockImplementation(async (actor: string) => ({
    id: actor,
    status: "SUCCEEDED",
    usd: 0,
    datasetId: actor,
  }));
});

const map = { id: "m1", user_id: "u1", platform: "youtube" as const, handle: "ch" };
const account = { name: "Channel", avatarUrl: null };
const video = (id: string): ItemRow => ({
  item_id: id,
  kind: "video",
  url: `https://www.youtube.com/watch?v=${id}`,
  title: `Title ${id}`,
  text: "",
  published_at: null,
  likes: null,
  views: 10,
  duration_seconds: 60,
  thumbnail_url: null,
  has_transcript: null,
});
const clip = (id: string, videoId: string, more: Row = {}): Row => ({
  id,
  user_id: "u1",
  source_type: "youtube",
  external_id: videoId,
  youtube_video_id: videoId,
  saved_at: "2026-01-01T00:00:00Z",
  deleted_at: null,
  ...more,
});

describe("linkClips", () => {
  it("makes an unsaved clip for an item, in her summary language", async () => {
    const ids = await linkClips(map, [video("a")], account);
    expect(ids).toEqual(new Map([["a", "new-1"]]));
    expect(tables.clips).toEqual([
      expect.objectContaining({
        youtube_video_id: "a",
        video_title: "Title a",
        video_channel: "Channel",
        status: "completed",
        summary_language: "ko",
        saved_at: null,
      }),
    ]);
    expect(tables.clips[0]).not.toHaveProperty("summary_json");
    expect(tables.account_map_items[0]).toMatchObject({ item_id: "a", clip_id: "new-1" });
  });

  it("links a clip she saved and changes nothing on it", async () => {
    const saved = clip("mine", "a", { video_title: "Renamed", tags: ["x"], user_notes: "n" });
    tables.clips = [clip("unsaved", "a", { saved_at: null }), { ...saved }];
    expect(await linkClips(map, [video("a")], account)).toEqual(new Map([["a", "mine"]]));
    expect(tables.clips[1]).toEqual(saved);
    expect(db.written("clips")).toEqual([]);
  });

  it("does not link a clip she deleted, or another person's", async () => {
    tables.clips = [
      clip("gone", "a", { deleted_at: "2026-02-01T00:00:00Z" }),
      clip("theirs", "a", { user_id: "u2" }),
    ];
    expect((await linkClips(map, [video("a")], account)).get("a")).toBe("new-1");
  });

  it("two maps at once over the same videos share one unsaved clip each", async () => {
    race = () => tables.clips.push(clip("theirs-first", "a", { saved_at: null }));
    const ids = await linkClips(map, [video("a"), video("b")], account);
    expect(ids).toEqual(
      new Map([
        ["a", "theirs-first"],
        ["b", "new-1"],
      ]),
    );
    expect(tables.clips).toHaveLength(2);
  });

  it("a post becomes a clip like a saved one, found again by its id", async () => {
    const x = { ...map, platform: "x" as const, handle: "pat" };
    const post: ItemRow = { ...video("7"), kind: "tweet", url: "https://t.co/z", text: "words" };
    await linkClips(x, [post], { name: "Pat", avatarUrl: "https://a/p.jpg" });
    expect(tables.clips[0]).toMatchObject({
      source_type: "tweet",
      source_url: "https://x.com/pat/status/7",
      video_title: "Pat (@pat)",
      author: "pat",
      content: "words",
      saved_at: null,
    });
  });

  it("a long post's opening never ends in half an emoji, which would fail the whole map", async () => {
    const x = { ...map, platform: "x" as const, handle: "pat" };
    const text = `${"a".repeat(199)}😀 more`;
    const post: ItemRow = { ...video("7"), kind: "tweet", url: "https://t.co/z", text };
    await linkClips(x, [post], { name: null, avatarUrl: null });
    expect(tables.clips[0]).toMatchObject({ content: text, excerpt: "a".repeat(199) });
  });
});

describe("transcripts", () => {
  it("takes one already on any clip, in English or an unrecorded language", async () => {
    tables.clips = [
      clip("c1", "a", { user_id: "u2", transcript: "A", transcript_language: "en" }),
      clip("c2", "b", { user_id: "u2", transcript: "B", transcript_language: null }),
      clip("c3", "c", { user_id: "u2", transcript: "C", transcript_language: "ko" }),
    ];
    expect(await heldTranscripts(["a", "b", "c", "d"])).toEqual(
      new Map([
        ["a", { text: "A", language: "en" }],
        ["b", { text: "B", language: null }],
      ]),
    );
  });

  it("fills an empty one and never replaces one", async () => {
    tables.clips = [clip("c1", "a", { transcript: null }), clip("c2", "b", { transcript: "mine" })];
    await keepTranscripts(
      new Map([
        ["a", "c1"],
        ["b", "c2"],
      ]),
      new Map([
        ["a", { text: "new", language: "en" }],
        ["b", { text: "new", language: "en" }],
      ]),
    );
    expect(tables.clips.map((c) => c.transcript)).toEqual(["new", "mine"]);
  });
});

describe("timedTranscript", () => {
  const got = { success: "True", non_timestamped: "Hello world" };

  it("marks times as every other transcript does", () => {
    expect(
      timedTranscript({
        ...got,
        timestamped: [
          { text: "Hello", start: 0.08, duration: 2 },
          { text: "world", start: 2, duration: 2 },
          { text: "later", start: 65.4, duration: 2 },
        ],
      }),
    ).toBe("[0:00] Hello world [1:05] later");
  });

  it.each([
    ["absent", undefined],
    ["empty", []],
    ["not a list", "x"],
    ["lines without times", [{ text: "Hello" }]],
    ["lines without text", [{ start: 1 }]],
  ])("uses the bare text when the lines are %s", (_n, timestamped) => {
    expect(timedTranscript({ ...got, timestamped } as never)).toBe("Hello world");
  });

  it("is null when the scraper got none, and cut to what a clip may hold", () => {
    expect(timedTranscript({ success: "False", non_timestamped: "" })).toBeNull();
    expect(timedTranscript({ success: true, non_timestamped: "a".repeat(260_000) })).toHaveLength(
      250_000,
    );
  });
});

const build = () =>
  (buildMap as unknown as Handler)({
    event: { data: { mapId: "m1", userId: "u1" } },
    step: { run: async (_n: string, fn: () => unknown) => fn(), sleep: vi.fn() },
  });
const mapRow = (platform: string): Row => ({
  id: "m1",
  user_id: "u1",
  platform,
  handle: "pat",
  name: "Pat",
  url: "https://example.com",
  scope: { mode: "latest", count: 100 },
  skip_replies: false,
});

describe("building a YouTube map", () => {
  beforeEach(() => {
    tables.account_maps = [mapRow("youtube")];
    datasets.videos = ["a", "b"].map((id): ScrapedVideo => ({ id, title: `Title ${id}` }));
    datasets.transcripts = [
      {
        success: "True",
        video_id: "b",
        non_timestamped: "Bee",
        timestamped: [{ text: "Bee", start: 0, duration: 1 }],
      },
    ];
  });

  it("fetches only the transcripts nobody holds, and stores all before the first note", async () => {
    tables.clips = [
      clip("c1", "a", { user_id: "u2", transcript: "[0:00] Held", transcript_language: "en" }),
    ];
    await build();
    const asked = startRun.mock.calls.filter(([actor]) => actor === "transcripts");
    expect(asked).toHaveLength(1);
    expect(asked[0][1].youtube_url).toEqual(["https://www.youtube.com/watch?v=b"]);

    const mine = tables.clips.filter((c) => c.user_id === "u1");
    expect(mine.map((c) => [c.external_id, c.transcript, c.saved_at])).toEqual([
      ["a", "[0:00] Held", null],
      ["b", "[0:00] Bee", null],
    ]);
    expect(storedAtNote[0]).toEqual(["[0:00] Held", "[0:00] Held", "[0:00] Bee"]);
    expect(tables.account_map_items.map((i) => [i.text, i.has_transcript])).toEqual([
      ["a note", true],
      ["a note", true],
    ]);
  });

  it("keeps the transcripts when the notes fail", async () => {
    videoNote.mockRejectedValue(new Error("529"));
    await build();
    expect(tables.clips.find((c) => c.external_id === "b")?.transcript).toBe("[0:00] Bee");
    expect(tables.account_map_items.map((i) => i.text)).toEqual(["Title a", "Title b"]);
  });

  it("asks the scraper for nothing when every transcript is held", async () => {
    tables.clips = ["a", "b"].map((v) => clip(`c${v}`, v, { transcript: v }));
    await build();
    expect(startRun.mock.calls.map(([actor]) => actor)).toEqual(["videos"]);
    expect(tables.clips).toHaveLength(2);
  });
});

describe("building an X map", () => {
  const tweet = (id: string): ScrapedTweet => ({
    id,
    url: `https://x.com/pat/status/${id}`,
    text: `post ${id}`,
    author: { userName: "pat", name: "Pat" },
    replyCount: 1,
  });
  const post = (id: string, clipId: string, external = id) =>
    clip(clipId, external, { source_type: "tweet", youtube_video_id: null });

  beforeEach(() => {
    tables.account_maps = [mapRow("x")];
    datasets.tweets = ["1", "2", "3", "4"].map(tweet);
    // 2, 3 and 4 are the rest of 1's thread.
    readThread.mockImplementation(async (id: string) =>
      id === "1" ? { text: "the whole thread", ids: ["1", "2", "3", "4"] } : null,
    );
  });

  it("a thread is one clip, with all its text", async () => {
    await build();
    expect(tables.account_map_items.map((i) => i.item_id)).toEqual(["1"]);
    expect(tables.clips.map((c) => [c.external_id, c.content])).toEqual([
      ["1", "the whole thread"],
    ]);
  });

  it("a part's unsaved clip goes, unless it is saved or another map holds it", async () => {
    tables.clips = [
      { ...post("2", "loose"), saved_at: null },
      post("3", "saved"),
      { ...post("4", "shared"), saved_at: null },
    ];
    tables.account_map_items = [
      { map_id: "m1", item_id: "2", clip_id: "loose" },
      { map_id: "m1", item_id: "3", clip_id: "saved" },
      { map_id: "m1", item_id: "4", clip_id: "shared" },
      { map_id: "m2", item_id: "4", clip_id: "shared" },
    ];
    await build();
    expect(tables.clips.map((c) => c.id)).toEqual(["saved", "shared", "new-1"]);
  });
});

describe("building a Reddit map", () => {
  const at = "2026-12-30T10:00:00Z";
  const post = {
    _status: "found",
    name: "t3_abc",
    title: "Which kiln?",
    selftext: "Small garage.",
    permalink: "/r/Pottery/comments/abc/which_kiln/",
    score: 12,
    createdAt: at,
  };
  const comment = {
    _status: "found",
    name: "t1_k9x",
    body: "Buy used.",
    link_title: "First kiln?",
    permalink: "/r/Pottery/comments/zzz/first_kiln/k9x/",
    score: 40,
    createdAt: at,
  };
  const build = () => {
    tables.account_maps = [
      {
        id: "m1",
        user_id: "u1",
        platform: "reddit",
        handle: "maren",
        name: null,
        url: "https://www.reddit.com/user/maren/",
        scope: { mode: "latest", count: 100 },
      },
    ];
    startRun.mockImplementation(async (actor: string, input: Row) => {
      const id = actor === "reddit" ? String(input.contentType) : actor;
      return { id, status: "SUCCEEDED", usd: 0, datasetId: id };
    });
    return (buildMap as unknown as Handler)({
      event: { data: { mapId: "m1", userId: "u1" } },
      step: { run: async (_n: string, fn: () => unknown) => fn(), sleep: async () => {} },
    });
  };

  it("makes posts and comments unsaved clips, and links a thread she already saved", async () => {
    datasets.posts = [post];
    datasets.comments = [comment];
    datasets.profile = [{ icon_img: "https://styles.redditmedia.com/a.png?w=1&amp;s=2" }];
    tables.clips = [
      clip("saved", "t3_abc", { source_type: "web", youtube_video_id: null, video_title: "Mine" }),
    ];
    await build();
    expect(tables.account_map_items.map((i) => [i.item_id, i.kind, i.clip_id])).toEqual([
      ["t3_abc", "post", "saved"],
      ["t1_k9x", "comment", "new-1"],
    ]);
    expect(tables.clips).toHaveLength(2);
    expect(tables.clips[1]).toMatchObject({
      source_type: "web",
      saved_at: null,
      external_id: "t1_k9x",
      video_title: "Comment on “First kiln?”",
      author: "maren",
      content: "Buy used.",
      source_metadata: { kind: "reddit", comment: true, siteName: "r/Pottery", score: 40 },
    });
    expect(tables.account_maps[0]).toMatchObject({
      status: "ready",
      avatar_url: "https://styles.redditmedia.com/a.png?w=1&s=2",
    });
    // Half posts at most; comments fill what the posts leave.
    const asked = startRun.mock.calls.filter((c) => c[0] === "reddit").map((c) => c[1] as Row);
    expect(asked.map((i) => [i.contentType, i.maxItemsPerUser])).toEqual([
      ["posts", 50],
      ["comments", 99],
    ]);
  });

  it("asks once more when Reddit was unavailable, and says so when there is no such user", async () => {
    datasets.posts = [{ _status: "unavailable" }];
    datasets.comments = [comment];
    await build();
    expect(startRun.mock.calls.filter((c) => (c[1] as Row).contentType === "posts")).toHaveLength(
      2,
    );
    expect(tables.account_map_items).toHaveLength(1);
    datasets.posts = [{ _status: "not_found" }];
    await expect(build()).rejects.toThrow("Reddit has no such user");
  });
});
