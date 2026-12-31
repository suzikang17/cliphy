import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeDb, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// A Reddit thread's summary says where people agree and don't.

let db: FakeDb;
vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
vi.mock("../../lib/jobs.js", () => ({ jobs: { define: (_c: unknown, fn: unknown) => fn } }));
vi.mock("../../services/embedding.js", () => ({ generateEmbedding: async () => [0.1] }));
vi.mock("../../services/chooseTags.js", () => ({ chooseTags: async () => null }));
vi.mock("../../services/enrich.js", async (orig) => ({
  ...(await orig<typeof import("../../services/enrich.js")>()),
  enrichClip: async () => ({ summary: "Short.", tags: ["clay"], category: "reference" }),
}));
const summarizeThread = vi.fn();
vi.mock("../../services/thread-summary.js", () => ({
  summarizeThread: (...a: unknown[]) => summarizeThread(...a),
}));

const { embedClip } = await import("../embed-clip.js");
const run = () =>
  (embedClip as unknown as (ctx: unknown) => Promise<unknown>)({
    event: { data: { clipId: "c1" } },
    step: { run: async (_n: string, fn: () => unknown) => fn() },
  });
const clip = (kind: string) => ({
  id: "c1",
  source_type: "web",
  content: "The question\n\nu/d · 2 points\nBuy used",
  video_title: "Which kiln?",
  user_id: "u1",
  saved_at: "2026-12-30T10:00:00Z",
  source_metadata: { kind },
});
const stored = () =>
  (db.written("clips", "update") as Record<string, unknown>[]).find((u) => u.summary_json)
    ?.summary_json;

const thread = {
  summary: "Buy used.",
  keyPoints: ["Check the outlet"],
  timestamps: [],
  contextSection: { title: "Where they disagree", icon: "", items: ["Size"] },
};
beforeEach(() => {
  summarizeThread.mockReset().mockResolvedValue(thread);
});
const use = (kind: string) => {
  db = makeDb((op: Op) => (op.single ? { data: clip(kind) } : { data: [] }));
};

describe("embed-clip", () => {
  it("summarizes a thread as a thread", async () => {
    use("reddit");
    await run();
    expect(summarizeThread).toHaveBeenCalledWith("Which kiln?", clip("reddit").content);
    expect(stored()).toEqual(thread);
  });
  it("keeps the short summary when that fails", async () => {
    use("reddit");
    summarizeThread.mockRejectedValue(new Error("busy"));
    await run();
    expect(stored()).toEqual({ summary: "Short.", keyPoints: [], timestamps: [] });
  });
  it("leaves articles as they were", async () => {
    use("article");
    await run();
    expect(summarizeThread).not.toHaveBeenCalled();
  });
});
