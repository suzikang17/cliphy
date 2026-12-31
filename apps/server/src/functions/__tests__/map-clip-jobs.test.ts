import { beforeEach, describe, expect, it, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import { eqValue, makeDb, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// The jobs that read a clip in full, on one only a map holds (ADR 0080): it
// gets its summary, but no tags and no embedding until it is saved.

type Row = Record<string, unknown>;
type Handler = (ctx: unknown) => Promise<unknown>;

let db: FakeDb;
let clip: Row;
let other: Row | null;
const rpc = vi.fn(async () => ({ data: null, error: null }));
const send = vi.fn<(event: unknown) => Promise<void>>(async () => undefined);
const failed: Record<string, Handler> = {};

vi.mock("../../lib/supabase.js", () => ({
  supabase: { from: (t: string) => db.from(t), rpc: (...a: unknown[]) => rpc(...(a as [])) },
}));
vi.mock("../../lib/jobs.js", () => ({
  jobs: {
    define: (config: { id: string; onFailure?: Handler }, fn: Handler) => {
      if (config.onFailure) failed[config.id] = config.onFailure;
      return fn;
    },
    send: (e: unknown) => send(e),
  },
}));
vi.mock("../../lib/sentry.js", () => ({
  Sentry: { captureException: vi.fn(), flush: vi.fn(async () => true) },
}));
const fetchTranscript = vi.fn();
vi.mock("../../services/transcript.js", () => ({
  MAX_TRANSCRIPT_LENGTH: 250_000,
  TranscriptNotAvailableError: class extends Error {},
  fetchTranscript: (...a: unknown[]) => fetchTranscript(...a),
}));
const summarizeTranscript = vi.fn();
vi.mock("../../services/summarizer.js", () => ({
  summarizeTranscript: (...a: unknown[]) => summarizeTranscript(...a),
}));
vi.mock("../../services/youtubeChannel.js", () => ({
  fetchChannelAvatar: vi.fn(async () => null),
}));
const autoTagClip = vi.fn<(id: string) => Promise<unknown>>(async () => ({
  applied: [],
  suggested: [],
}));
vi.mock("../../services/auto-tag.js", () => ({ autoTagClip: (id: string) => autoTagClip(id) }));
const generateEmbedding = vi.fn(async () => [0.1]);
vi.mock("../../services/embedding.js", () => ({ generateEmbedding: () => generateEmbedding() }));
const enrichClip = vi.fn();
vi.mock("../../services/enrich.js", async (original) => ({
  enrichPlan: (await original<{ enrichPlan: unknown }>()).enrichPlan,
  enrichClip: (...a: unknown[]) => enrichClip(...a),
}));
const chooseTags = vi.fn(async () => ({ tags: ["chosen"], suggested: [] }));
vi.mock("../../services/chooseTags.js", () => ({ chooseTags: () => chooseTags() }));
vi.mock("../../services/lesson.js", () => ({ findLesson: vi.fn(async () => null) }));

const { summarizeVideo } = await import("../summarize-video.js");
const { embedClip } = await import("../embed-clip.js");

const step = { run: async (_n: string, fn: () => unknown) => fn() };
const summarize = (data: Row = {}) =>
  (summarizeVideo as unknown as Handler)({
    event: { data: { summaryId: "c1", videoId: "vid", videoTitle: "Untitled Video", ...data } },
    step,
  });
const embed = (data: Row = {}) =>
  (embedClip as unknown as Handler)({ event: { data: { clipId: "c1", ...data } }, step });
const fail = (id: string, data: Row) =>
  failed[id]({ event: { data: { event: { data }, error: { message: "boom" } } } });

const cacheLookup = () =>
  db.ops.find((o) => o.action === "select" && o.filters.some(([m]) => m === "neq"));
const writes = () => db.written("clips", "update") as Row[];

beforeEach(() => {
  layer("unit");
  epic("Maps");
  feature("Reading a clip in full");
  vi.clearAllMocks();
  other = null;
  clip = {
    id: "c1",
    user_id: "u1",
    source_type: "youtube",
    youtube_video_id: "vid",
    summary_language: "en",
    transcript: null,
    transcript_language: null,
    video_title: "Mine",
    video_channel: null,
    video_duration_seconds: null,
    content: null,
    summary_json: null,
    tags: [],
    saved_at: null,
  };
  db = makeDb((op: Op) => {
    if (op.table !== "clips") return {};
    if (op.action === "update") {
      Object.assign(clip, op.payload);
      return { data: { saved_at: clip.saved_at } };
    }
    if (eqValue(op, "id") === "c1") return { data: { ...clip } };
    return { data: op.single ? other : [] };
  });
  fetchTranscript.mockResolvedValue({ text: "fetched", truncated: false, language: "en" });
  summarizeTranscript.mockResolvedValue({ summary: "S", keyPoints: [], timestamps: [] });
  enrichClip.mockResolvedValue({ summary: "S", tags: ["ai"], category: "tech" });
});

describe("summarize-video: whose transcript", () => {
  it("uses the clip's own first", async () => {
    Object.assign(clip, { transcript: "[0:00] Kept", transcript_language: "en" });
    await summarize();
    expect(summarizeTranscript).toHaveBeenCalledWith("[0:00] Kept", "Mine", "English", "English");
    expect(cacheLookup()).toBeUndefined();
    expect(fetchTranscript).not.toHaveBeenCalled();
  });

  it("then one from the same video in the same language, by the column that exists", async () => {
    clip.summary_language = "ko";
    other = { transcript: "theirs", transcript_language: "ko" };
    await summarize();
    const filters = cacheLookup()?.filters;
    expect(filters).toContainEqual(["eq", "youtube_video_id", "vid"]);
    expect(filters).toContainEqual(["eq", "transcript_language", "ko"]);
    expect(filters?.map(([, col]) => col)).not.toContain("video_id");
    expect(fetchTranscript).not.toHaveBeenCalled();
    expect(clip).toMatchObject({ transcript: "theirs", transcript_language: "ko" });
  });

  it("a reused one fills in only what this clip lacks", async () => {
    other = {
      transcript: "theirs",
      transcript_language: "en",
      video_title: "Theirs",
      video_channel: "Channel",
      video_duration_seconds: 60,
    };
    await summarize();
    expect(clip).toMatchObject({
      video_title: "Mine",
      video_channel: "Channel",
      video_duration_seconds: 60,
    });
  });

  it("and is fetched when nobody has it", async () => {
    await summarize();
    expect(fetchTranscript).toHaveBeenCalledWith("vid", { language: "en" });
  });
});

describe("summarize-video: a clip only a map holds", () => {
  it("is summarized, with no tags and no embedding", async () => {
    await summarize({ counted: false });
    expect(clip).toMatchObject({ status: "completed", summary_json: { summary: "S" } });
    expect(autoTagClip).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("saved while it was being summarized, it gets both", async () => {
    summarizeTranscript.mockImplementation(async () => {
      clip.saved_at = "2026-12-31T12:00:00Z";
      return { summary: "S", keyPoints: [], timestamps: [] };
    });
    await summarize({ counted: false });
    expect(autoTagClip).toHaveBeenCalledWith("c1");
    expect(send).toHaveBeenCalledWith({ name: "clip/embed.requested", data: { clipId: "c1" } });
  });

  it("a failed run gives a count back only when it took one", async () => {
    await fail("summarize-video", { summaryId: "c1", videoId: "vid", counted: false });
    expect(clip).toMatchObject({ status: "failed", error_message: "boom" });
    expect(rpc).not.toHaveBeenCalled();
    await fail("summarize-video", { summaryId: "c1", videoId: "vid" });
    expect(rpc).toHaveBeenCalledWith("decrement_monthly_count", { p_user_id: "u1" });
  });
});

describe("embed-clip: a post only a map holds", () => {
  beforeEach(() => {
    Object.assign(clip, { source_type: "tweet", content: "words", status: "processing" });
  });

  it("gets its summary, no tags, no embedding, and is then completed", async () => {
    expect(await embed({ finish: true })).toEqual({ clipId: "c1", status: "unsaved" });
    expect(clip).toMatchObject({
      status: "completed",
      summary_json: { summary: "S", topics: ["ai"] },
      tags: [],
    });
    expect(writes().some((w) => "tags" in w || "embedding" in w)).toBe(false);
    expect(chooseTags).not.toHaveBeenCalled();
    expect(generateEmbedding).not.toHaveBeenCalled();
  });

  it("saved while it was being read, it gets both", async () => {
    enrichClip.mockImplementation(async () => {
      clip.saved_at = "2026-12-31T12:00:00Z";
      return { summary: "S", tags: ["ai"], category: "tech" };
    });
    await embed({ finish: true });
    expect(autoTagClip).toHaveBeenCalledWith("c1");
    expect(generateEmbedding).toHaveBeenCalled();
  });

  it("saved with its summary already there, it gets its tags and embedding", async () => {
    Object.assign(clip, {
      status: "completed",
      saved_at: "2026-12-31T12:00:00Z",
      summary_json: { summary: "S", keyPoints: [], timestamps: [] },
    });
    await embed({ tag: true });
    expect(enrichClip).not.toHaveBeenCalled();
    expect(autoTagClip).toHaveBeenCalledWith("c1");
    expect(generateEmbedding).toHaveBeenCalled();
  });

  it("a saved post is read as before", async () => {
    Object.assign(clip, { status: "completed", saved_at: "2026-12-31T12:00:00Z" });
    await embed();
    expect(clip).toMatchObject({ tags: ["chosen"], embedding: [0.1] });
    expect(autoTagClip).not.toHaveBeenCalled();
  });

  it("asked for again, the new summary replaces the old; a failure leaves the old", async () => {
    const old = { summary: "old", keyPoints: [], timestamps: [] };
    Object.assign(clip, { saved_at: "2026-12-31T12:00:00Z", summary_json: old });
    await fail("embed-clip", { clipId: "c1", finish: true, again: true });
    expect(clip).toMatchObject({ status: "completed", summary_json: old });
    clip.status = "processing";
    await embed({ finish: true, again: true });
    expect(clip).toMatchObject({ status: "completed", summary_json: { summary: "S" } });
  });

  it("when no summary can be written it is completed all the same", async () => {
    await fail("embed-clip", { clipId: "c1", finish: true });
    expect(clip).toMatchObject({ status: "completed", content: "words" });
  });
});
