import { beforeEach, describe, expect, it, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import { json, makeDb, passAuth, type FakeDb } from "../../test/fakeSupabase.js";

// Opening a map's clip asks for its summary, once.

type Row = Record<string, unknown>;
let db: FakeDb;
let clip: Row;
const send = vi.fn();
const rpc = vi.fn(async () => ({ data: false, error: null }));
vi.mock("../../lib/supabase.js", () => ({
  supabase: { from: (t: string) => db.from(t), rpc: (...a: unknown[]) => rpc(...(a as [])) },
}));
vi.mock("../../lib/jobs.js", () => ({ jobs: { send: (...a: unknown[]) => send(...a) } }));
vi.mock("../../middleware/auth.js", () => passAuth);

const { summaryRoutes } = await import("../../routes/summaries.js");
const { queueRoutes } = await import("../../routes/queue.js");
const full = async () => {
  const res = await summaryRoutes.request("/c1/full", json("POST"));
  return { status: res.status, body: await res.json() };
};
const retry = async () => queueRoutes.request("/c1/retry", json("POST"));

beforeEach(() => {
  layer("integration");
  epic("Maps");
  feature("Reading a clip in full");
  send.mockReset().mockResolvedValue(undefined);
  rpc.mockClear();
  clip = {
    id: "c1",
    user_id: "test-user-id",
    source_type: "youtube",
    youtube_video_id: "vid",
    video_title: "T",
    status: "completed",
    summary_json: null,
    saved_at: null,
    deleted_at: null,
    created_at: "2026-12-30T10:00:00Z",
  };
  db = makeDb((op) => {
    if (op.table !== "clips") return {};
    const fits = op.filters.every(([m, col, val]) =>
      m === "in" ? (val as unknown[]).includes(clip[col]) : (clip[col] ?? null) === val,
    );
    if (!fits) return { data: op.single ? null : [] };
    if (op.action === "update") Object.assign(clip, op.payload);
    return { data: op.single ? { ...clip } : [{ ...clip }] };
  });
});

describe("POST /summaries/:id/full", () => {
  it("starts a video's summary, uncounted", async () => {
    const { status, body } = await full();
    expect(status).toBe(200);
    expect(body.summary).toMatchObject({ id: "c1", status: "pending", unsaved: true });
    expect(send).toHaveBeenCalledWith({
      name: "video/summarize.requested",
      data: {
        summaryId: "c1",
        videoId: "vid",
        videoTitle: "T",
        userId: "test-user-id",
        counted: false,
      },
    });
    expect(clip.saved_at).toBeNull();
  });

  it("reads a post again, keeping its text", async () => {
    Object.assign(clip, { source_type: "tweet", youtube_video_id: null, content: "words" });
    const { body } = await full();
    expect(body.summary.status).toBe("processing");
    expect(send).toHaveBeenCalledWith({
      name: "clip/extract.requested",
      data: { clipId: "c1", keep: true },
    });
  });

  it("reads a Reddit post's comments and a comment's summary, but not a plain article", async () => {
    const web = { source_type: "web", youtube_video_id: null, content: "words" };
    for (const at of ["", "k9x/"]) {
      Object.assign(clip, web, {
        status: "completed",
        source_url: `https://www.reddit.com/r/a/comments/abc/x/${at}`,
      });
      await full();
    }
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith({
      name: "clip/extract.requested",
      data: { clipId: "c1", keep: true },
    });
    Object.assign(clip, web, { status: "completed", source_url: "https://example.com/a" });
    await full();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("starts nothing when it has its summary", async () => {
    clip.summary_json = { summary: "s", keyPoints: [], timestamps: [] };
    expect((await full()).body.summary.summaryJson.summary).toBe("s");
    expect(send).not.toHaveBeenCalled();
  });

  it("opened twice at once, starts one job", async () => {
    const answers = await Promise.all([full(), full()]);
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("tries one that failed again while only a map holds it", async () => {
    Object.assign(clip, { status: "failed", error_message: "No captions" });
    expect((await full()).body.summary).toMatchObject({ status: "pending" });
    expect(send.mock.calls[0][0].data).toMatchObject({ counted: false });
  });

  it("a saved one that failed is left to its own Retry, which may count", async () => {
    Object.assign(clip, { status: "failed", saved_at: clip.created_at });
    expect((await full()).body.summary.status).toBe("failed");
    expect(send).not.toHaveBeenCalled();
  });

  it("someone else's clip is not found", async () => {
    clip.user_id = "another";
    expect((await full()).status).toBe(404);
  });
});

describe("retrying a map's clip", () => {
  it.each([
    ["unsaved", null],
    ["saved from the map", "2026-12-31T10:00:00Z"],
  ])("a video %s costs nothing, at the month's limit too", async (_n, saved_at) => {
    Object.assign(clip, { status: "failed", saved_at });
    expect((await retry()).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
    expect(send.mock.calls[0][0].data).toMatchObject({ summaryId: "c1", counted: false });
  });

  it("a video saved the ordinary way is counted, and refused at the limit", async () => {
    Object.assign(clip, { status: "failed", saved_at: clip.created_at });
    expect((await retry()).status).toBe(429);
    expect(send).not.toHaveBeenCalled();
  });

  it("a post is read again, never sent to the video summarizer", async () => {
    Object.assign(clip, {
      source_type: "tweet",
      youtube_video_id: null,
      status: "failed",
      content: "words",
    });
    expect((await retry()).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({
      name: "clip/extract.requested",
      data: { clipId: "c1", keep: true },
    });
  });

  it("a post with no text is not summarized from its link alone when it can't be read", async () => {
    Object.assign(clip, { source_type: "tweet", youtube_video_id: null, status: "failed" });
    await retry();
    expect(send.mock.calls[0][0].data).toEqual({ clipId: "c1" });
  });

  it("a post keeps its summary until the new one is written", async () => {
    const summary_json = { summary: "s", keyPoints: [], timestamps: [] };
    Object.assign(clip, {
      source_type: "tweet",
      youtube_video_id: null,
      content: "words",
      saved_at: clip.created_at,
      summary_json,
    });
    expect((await retry()).status).toBe(200);
    expect(send.mock.calls[0][0].data).toEqual({ clipId: "c1", keep: true, again: true });
    expect(clip).toMatchObject({ status: "processing", summary_json });
  });
});

describe("POST /summaries/:id/save, pressed again", () => {
  const summary_json = { summary: "s", keyPoints: [], timestamps: [] };
  const save = () => summaryRoutes.request("/c1/save", json("POST"));

  it("asks for the tags and embedding the first press could not", async () => {
    Object.assign(clip, { summary_json, saved_at: "2026-12-31T10:00:00Z", embedding: null });
    expect((await save()).status).toBe(200);
    expect(send).toHaveBeenCalledWith({
      name: "clip/embed.requested",
      data: { clipId: "c1", tag: true },
    });
  });

  it("does nothing when they are there", async () => {
    Object.assign(clip, { summary_json, saved_at: "2026-12-31T10:00:00Z", embedding: "[1]" });
    await save();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("an article or a Reddit thread that failed", () => {
  it("is read again, not summarized as a video", async () => {
    Object.assign(clip, {
      source_type: "web",
      youtube_video_id: null,
      status: "failed",
      saved_at: "2026-12-30T10:00:00Z",
    });
    const res = await retry();
    expect(res.status).toBe(200);
    expect((await res.json()).summary).toMatchObject({ id: "c1", status: "processing" });
    expect(send).toHaveBeenCalledWith({
      name: "clip/extract.requested",
      data: { clipId: "c1", again: true },
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});
