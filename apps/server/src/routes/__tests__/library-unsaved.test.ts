import { beforeEach, describe, expect, it, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import { makeDb, passAuth, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// Five clips only a map holds. Everything that lists, searches or counts the
// Library must answer as if they were not there.

const unsaved = Array.from({ length: 5 }, (_, i) => ({
  id: `m${i}`,
  user_id: "test-user-id",
  source_type: "youtube",
  source_url: "https://a.test/page",
  youtube_video_id: `video00000${i}`,
  video_title: "From a map",
  video_duration_seconds: 600,
  status: "completed",
  summary_json: { summary: "s", keyPoints: [], timestamps: [] },
  tags: ["from-a-map"],
  saved_at: null,
  created_at: "2026-12-30T10:00:00Z",
  updated_at: "2026-12-30T10:00:00Z",
}));

const leavesOutUnsaved = (op: Op) =>
  op.filters.some(([m, col, val]) => m === "not" && col === "saved_at" && val === "is");

let db: FakeDb;
const rpc = vi.fn();
vi.mock("../../lib/supabase.js", () => ({
  supabase: { from: (t: string) => db.from(t), rpc: (...a: unknown[]) => rpc(...a) },
}));
vi.mock("../../middleware/auth.js", () => passAuth);
vi.mock("../../services/embedding.js", () => ({
  generateEmbedding: vi.fn(async () => [0.1]),
  generateEmbeddings: vi.fn(async (t: string[]) => t.map(() => [0.1])),
}));

const { summaryRoutes } = await import("../summaries.js");
const { queueRoutes } = await import("../queue.js");
const { inboxRoutes } = await import("../inbox.js");
const { reviewRoutes } = await import("../review.js");
const { usageRoutes } = await import("../usage.js");
const { topicRoutes } = await import("../topics.js");
const { digestRoutes } = await import("../digest.js");
const { pinsRoutes } = await import("../pins.js");

const TOPIC = { key: "t1", title: "T", clipIds: unsaved.map((c) => c.id) };

beforeEach(() => {
  layer("integration");
  epic("Library");
  feature("Unsaved clips stay out");
  // match_clips leaves them out in SQL (test-migration-061.sql); here it answers
  // with them, so a route that trusted it alone would be caught.
  rpc.mockResolvedValue({ data: unsaved.map((c) => ({ id: c.id, similarity: 0.9 })) });
  db = makeDb((op: Op) => {
    if (op.table === "clips") {
      const rows = leavesOutUnsaved(op) ? [] : unsaved;
      return { data: op.single ? (rows[0] ?? null) : rows, count: rows.length };
    }
    if (op.table === "users")
      return { data: { plan: "free", monthly_count_reset_at: "2026-12-01" } };
    if (op.table === "library_topics") return { data: { status: "ready", topics: [TOPIC] } };
    if (op.table === "digest_items")
      return op.single
        ? { data: { digest_date: "2026-12-28" } }
        : { data: [{ id: "d1", youtube_video_id: "v", because_clip_id: "m0" }] };
    if (op.table === "pinned_items")
      return op.single
        ? { data: { id: "p1", kind: "view", view_query: { search: "map" } } }
        : { data: [{ id: "p2", kind: "clip", clip_id: "m0", clip: { saved_at: null } }] };
    return { data: null };
  });
});

const ROUTES: [string, { request: (path: string) => Response | Promise<Response> }, string][] = [
  ["the Library list", queueRoutes, "/?lean=1&limit=30"],
  ["the whole Library", queueRoutes, "/"],
  ["summaries", summaryRoutes, "/"],
  ["summaries by tag", summaryRoutes, "/?tag=from-a-map"],
  ["search", summaryRoutes, "/search?q=map"],
  ["tags", summaryRoutes, "/tags"],
  ["the Inbox", inboxRoutes, "/"],
  ["review", reviewRoutes, "/"],
  ["usage", usageRoutes, "/"],
  ["a topic", topicRoutes, "/t1"],
  ["the digest", digestRoutes, "/"],
  ["pins", pinsRoutes, "/"],
  ["a pinned view", pinsRoutes, "/p1/items"],
];

describe("clips only a map holds", () => {
  it.each(ROUTES)("are not in %s", async (_name, routes, path) => {
    const res = await routes.request(path);
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("From a map");
    if (path !== "/?tag=from-a-map") expect(text).not.toContain("from-a-map");
    const reads = db.ops.filter((o) => o.table === "clips");
    expect(reads.filter((o) => !leavesOutUnsaved(o))).toEqual([]);
  });

  it("add nothing to the counts", async () => {
    const list = await (await summaryRoutes.request("/")).json();
    expect(list).toMatchObject({ summaries: [], total: 0 });
    const usage = await (await usageRoutes.request("/")).json();
    expect(usage).toMatchObject({ usage: { totalTimeSavedSeconds: 0 } });
    expect(await (await pinsRoutes.request("/")).json()).toEqual({ pins: [] });
  });

  it("lists are in the order things were saved, and the free week counts from it", async () => {
    await summaryRoutes.request("/");
    await queueRoutes.request("/?limit=30");
    const lists = db.ops.filter((o) => o.table === "clips");
    expect(lists.map((o) => o.orderedBy[0])).toEqual(["saved_at", "saved_at"]);
    expect(lists[0].filters.some(([m, col]) => m === "gte" && col === "saved_at")).toBe(true);
  });
});
