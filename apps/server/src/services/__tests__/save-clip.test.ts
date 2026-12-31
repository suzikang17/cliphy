import { beforeEach, describe, expect, it, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import { json, makeDb, passAuth, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// Every way of saving a link, on a clip a map already holds (ADR 0080): it is
// marked saved. Nothing is inserted and the month's count is not touched, so
// it is allowed at the limit too.

const VIDEO = "GLvFTMtw4Jk";
const WATCH = `https://www.youtube.com/watch?v=${VIDEO}`;

type Row = Record<string, unknown>;
let clip: Row;
let db: FakeDb;
const send = vi.fn();

/** `save_unsaved_clip`, as migration 061 has it. */
function saveUnsaved(type: unknown, externalId: unknown): Row[] {
  if (clip.saved_at || clip.source_type !== type || clip.external_id !== externalId) return [];
  clip.saved_at = "2026-12-31T12:00:00Z";
  return [{ ...clip }];
}

const rpc = vi.fn(async (name: string, args: Row): Promise<{ data: unknown; error: null }> => {
  if (name === "save_unsaved_clip") {
    return { data: saveUnsaved(args.p_source_type, args.p_external_id), error: null };
  }
  if (name === "enqueue_video") {
    const [row] = saveUnsaved("youtube", args.p_video_id);
    return {
      data: row
        ? { outcome: "promoted", row, position: 1 }
        : { outcome: "limited", limit: 5, plan: "free" },
      error: null,
    };
  }
  // The month is used up: anything that asks is refused.
  if (name === "increment_monthly_count") return { data: false, error: null };
  if (name === "increment_monthly_count_batch") return { data: 0, error: null };
  return { data: null, error: null };
});

vi.mock("../../lib/supabase.js", () => ({
  supabase: { from: (t: string) => db.from(t), rpc: (n: string, a: Row) => rpc(n, a) },
}));
vi.mock("../../lib/jobs.js", () => ({ jobs: { send: (...a: unknown[]) => send(...a) } }));
vi.mock("../../middleware/auth.js", () => passAuth);
vi.mock("../youtube.js", () => ({
  fetchChannelVideos: vi.fn(async () => [{ videoId: VIDEO, title: "T" }]),
  fetchLikedVideos: vi.fn(),
  fetchMyPlaylists: vi.fn(),
  fetchPlaylistVideos: vi.fn(),
}));

const { clipsRoutes } = await import("../../routes/clips.js");
const { queueRoutes } = await import("../../routes/queue.js");
const { digestRoutes } = await import("../../routes/digest.js");
const { summaryRoutes } = await import("../../routes/summaries.js");
const { pinPage } = await import("../pin-page.js");
const { pollAndQueueSubscription } = await import("../subscriptions.js");
const { externalIdOf } = await import("../../lib/externalId.js");

/** Whether a query's filters let the one clip through. */
function matches(op: Op): boolean {
  return op.filters.every(([m, col, val]) => {
    const has = clip[col] ?? null;
    if (m === "eq") return has === val;
    if (m === "is") return has === val;
    if (m === "not") return has !== null;
    if (m === "in") return (val as unknown[]).includes(has);
    if (m === "neq") return has !== val;
    return true;
  });
}

beforeEach(() => {
  layer("integration");
  epic("Maps");
  feature("Saving a map's clip");
  send.mockReset().mockResolvedValue(undefined);
  rpc.mockClear();
  clip = {
    id: "held",
    user_id: "test-user-id",
    source_type: "youtube",
    youtube_video_id: VIDEO,
    external_id: VIDEO,
    source_url: null,
    video_title: "From a map",
    status: "completed",
    summary_json: null,
    tags: [],
    saved_at: null,
    deleted_at: null,
    created_at: "2026-12-30T10:00:00Z",
    updated_at: "2026-12-30T10:00:00Z",
  };
  db = makeDb((op) => {
    if (op.table === "clips") {
      if (op.action === "insert") throw new Error("a second clip was inserted");
      if (!matches(op)) return { data: op.single ? null : [] };
      if (op.action === "update") Object.assign(clip, op.payload);
      return { data: op.single ? { ...clip } : [{ ...clip }] };
    }
    if (op.table === "users") return { data: { plan: "pro" } };
    if (op.table === "digest_items" && op.action === "select")
      return { data: { id: "d1", youtube_video_id: VIDEO, video_title: "T", kept_clip_id: null } };
    if (op.table === "subscriptions" && op.action === "select")
      return {
        data: {
          is_active: true,
          user_id: "test-user-id",
          type: "channel",
          source_id: "UC1",
          skipped_count: 0,
          users: { plan: "free" },
        },
      };
    if (op.table === "pinned_items")
      return op.action === "insert" ? { data: { id: "p1", kind: "clip", clip_id: "held" } } : {};
    return {};
  });
});

const asPost = () =>
  Object.assign(clip, {
    source_type: "tweet",
    youtube_video_id: null,
    external_id: "1",
    source_url: "https://x.com/a/status/1",
    content: "what the map read",
  });

const noCountTaken = () =>
  expect(rpc.mock.calls.map(([n]) => n)).not.toContain("increment_monthly_count");

describe("saving a video a map holds", () => {
  const ways: [string, () => Promise<Response>, number][] = [
    ["the share sheet", async () => clipsRoutes.request("/", json("POST", { url: WATCH })), 201],
    ["the queue", async () => queueRoutes.request("/", json("POST", { videoUrl: WATCH })), 201],
    [
      "a batch",
      async () => queueRoutes.request("/batch", json("POST", { videos: [{ videoUrl: WATCH }] })),
      201,
    ],
    [
      "quick save",
      async () => clipsRoutes.request("/quick", json("POST", { url: WATCH, title: "T" })),
      201,
    ],
    ["keeping it from the digest", async () => digestRoutes.request("/d1/keep", json("POST")), 201],
    ["Save on its page", async () => summaryRoutes.request("/held/save", json("POST")), 200],
  ];

  it.each(ways)(
    "%s marks it saved, uncounted, and starts its summary",
    async (_n, save, status) => {
      const res = await save();
      expect(res.status).toBe(status);
      expect(JSON.stringify(await res.json())).toContain("held");
      expect(clip.saved_at).not.toBeNull();
      noCountTaken();
      expect(rpc.mock.calls.map(([n]) => n)).not.toContain("increment_monthly_count_batch");
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith({
        name: "video/summarize.requested",
        data: expect.objectContaining({ summaryId: "held", videoId: VIDEO, counted: false }),
      });
    },
  );

  it("a followed channel's new video is marked saved, at the month's limit too", async () => {
    await pollAndQueueSubscription("s1");
    expect(clip.saved_at).not.toBeNull();
    noCountTaken();
    expect(send).toHaveBeenCalledTimes(1);
    expect(db.written("subscriptions")).toEqual([{ last_checked_at: expect.any(String) }]);
  });

  it("answers it as a video waiting for its summary", async () => {
    const res = await queueRoutes.request("/", json("POST", { videoUrl: WATCH }));
    const { summary, position } = await res.json();
    expect(summary).toMatchObject({ id: "held", status: "pending" });
    expect(summary).not.toHaveProperty("unsaved");
    expect(position).toBe(1);
  });

  it("one that already has its summary gets its tags and embedding only", async () => {
    clip.summary_json = { summary: "s", keyPoints: [], timestamps: [] };
    const res = await summaryRoutes.request("/held/save", json("POST"));
    expect((await res.json()).summary.status).toBe("completed");
    expect(send.mock.calls).toEqual([
      [{ name: "clip/embed.requested", data: { clipId: "held", tag: true } }],
    ]);
  });

  it("one being summarized is only marked saved: that run tags it", async () => {
    clip.status = "processing";
    await summaryRoutes.request("/held/save", json("POST"));
    expect(clip.saved_at).not.toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("Save twice sends one job", async () => {
    await summaryRoutes.request("/held/save", json("POST"));
    const again = await summaryRoutes.request("/held/save", json("POST"));
    expect(again.status).toBe(200);
    expect((await again.json()).summary.id).toBe("held");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a save whose job could not start is picked up by the next one", async () => {
    send.mockRejectedValueOnce(new Error("queue down"));
    expect((await summaryRoutes.request("/held/save", json("POST"))).status).toBe(500);
    expect(clip.status).toBe("completed");
    await summaryRoutes.request("/held/save", json("POST"));
    expect(clip.status).toBe("pending");
  });
});

describe("saving a post a map holds", () => {
  beforeEach(() => void asPost());

  it.each([
    ["the share sheet", "/", { url: "https://twitter.com/a/status/1?s=20", note: "mine" }],
    [
      "quick save",
      "/quick",
      { url: "https://twitter.com/a/status/1?s=20", title: "T", note: "mine" },
    ],
    [
      "a bookmark",
      "/",
      { url: "https://twitter.com/a/status/1?s=20", tier: "metadata", note: "mine" },
    ],
  ])("%s finds it whatever form the link took, and keeps the note", async (_n, path, body) => {
    const res = await clipsRoutes.request(path, json("POST", body));
    expect(res.status).toBe(201);
    expect((await res.json()).clip.id).toBe("held");
    expect(clip).toMatchObject({ user_notes: "mine", content: "what the map read" });
    expect(clip.saved_at).not.toBeNull();
    expect(send.mock.calls).toEqual([
      [{ name: "clip/extract.requested", data: { clipId: "held", keep: true } }],
    ]);
  });

  it("pinning it saves it", async () => {
    const { clip: pinned } = await pinPage({
      userId: "test-user-id",
      url: "https://twitter.com/a/status/1",
    });
    expect(pinned.id).toBe("held");
    expect(clip.saved_at).not.toBeNull();
  });
});

describe("externalIdOf", () => {
  it.each([
    ["youtube", "https://youtu.be/GLvFTMtw4Jk?t=3", "GLvFTMtw4Jk"],
    ["tweet", "https://x.com/a/status/1", "1"],
    ["tweet", "https://twitter.com/a/status/1?s=20", "1"],
    ["tweet", "https://www.x.com/a/status/1/photo/1", "1"],
    ["tweet", "https://mobile.twitter.com/a/status/1", "1"],
    ["tweet", "https://x.com/a", null],
    ["web", "https://example.com/status/1", null],
  ])("%s %s → %s", (type, url, id) => {
    expect(externalIdOf(type, url)).toBe(id);
  });
});
