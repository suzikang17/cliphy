import { beforeEach, describe, expect, it, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import { json, makeDb, passAuth, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// A map's items open their clips, and removing a clip or a map leaves the
// other whole (ADR 0080).

type Row = Record<string, unknown>;
let db: FakeDb;
let respond: (op: Op) => Row | undefined;
const rpc = vi.fn();
vi.mock("../../lib/supabase.js", () => ({
  supabase: { from: (t: string) => db.from(t), rpc: (...a: unknown[]) => rpc(...a) },
}));
vi.mock("../../lib/jobs.js", () => ({ jobs: { send: vi.fn() } }));
vi.mock("../../middleware/auth.js", () => passAuth);

const { mapRoutes } = await import("../maps.js");
const { summaryRoutes } = await import("../summaries.js");
const { queueRoutes } = await import("../queue.js");

const item = (id: string, more: Row = {}): Row => ({
  item_id: id,
  kind: "video",
  url: `https://www.youtube.com/watch?v=${id}`,
  title: id,
  text: "note",
  idea_key: "k",
  clip_id: null,
  clip: null,
  ...more,
});

beforeEach(() => {
  layer("integration");
  epic("Maps");
  feature("Map items are clips");
  rpc.mockReset();
  respond = () => undefined;
  db = makeDb((op) => respond(op));
});

describe("a map's items", () => {
  it("carry their clip and whether it is saved; one with no clip carries neither", async () => {
    respond = (op) =>
      op.table === "account_maps"
        ? { data: { id: "m1", platform: "youtube", ideas: [{ key: "k", startWith: [] }] } }
        : {
            data: [
              item("a", { clip_id: "c1", clip: { saved_at: null, deleted_at: null } }),
              item("b", { clip_id: "c2", clip: { saved_at: "2026-12-31", deleted_at: null } }),
              item("c"),
              item("d", { clip_id: "c4", clip: { saved_at: null, deleted_at: "2026-12-31" } }),
            ],
          };
    const { items } = await (await mapRoutes.request("/m1/ideas/k")).json();
    const link = (i: Row) => [i.id, i.clipId, i.saved];
    expect(items.map(link)).toEqual([
      ["a", "c1", false],
      ["b", "c2", true],
      ["c", undefined, undefined],
      ["d", undefined, undefined],
    ]);
    expect(items[2]).not.toHaveProperty("clipId");
    const read = db.ops.find((o) => o.table === "account_map_items");
    expect(read?.columns).toContain("clip_id");
    expect(read?.columns).not.toMatch(/\*|transcript/);
  });
});

describe("DELETE /maps/:id", () => {
  it("takes the map and its unsaved clips in one call", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const res = await mapRoutes.request("/m1", json("DELETE"));
    expect(await res.json()).toEqual({ deleted: true });
    expect(rpc).toHaveBeenCalledWith("delete_account_map", {
      p_user_id: "test-user-id",
      p_map_id: "m1",
    });
  });

  it("is a 404 for a map that is not theirs", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect((await mapRoutes.request("/m1", json("DELETE"))).status).toBe(404);
  });
});

describe("deleting a clip", () => {
  const clip = { id: "c1", status: "completed", user_id: "test-user-id" };
  const linked = (yes: boolean) => (op: Op) =>
    op.table === "account_map_items"
      ? { data: yes ? [{ map_id: "m1" }] : [] }
      : { data: op.single ? clip : [clip] };

  const ways = [
    ["its page", () => summaryRoutes.request("/c1", json("DELETE"))],
    ["the queue", () => queueRoutes.request("/c1", json("DELETE"))],
  ] as const;

  it.each(ways)("from %s, one a map links goes back to the map, bare", async (_n, remove) => {
    respond = linked(true);
    const res = await remove();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ deleted: true });
    const writes = db.ops.filter((o) => o.table === "clips" && o.action !== "select");
    expect(writes.map((w) => w.payload)).toEqual([
      {
        saved_at: null,
        tags: [],
        suggested_tags: [],
        user_notes: null,
        archived_at: null,
        embedding: null,
      },
    ]);
    expect(writes[0].filters).toContainEqual(["eq", "user_id", "test-user-id"]);
  });

  it("one no map links is deleted as before", async () => {
    respond = linked(false);
    await ways[0][1]();
    expect(db.written("clips")).toEqual([{ deleted_at: expect.any(String) }]);
    db.ops.length = 0;
    await ways[1][1]();
    expect(db.ops.filter((o) => o.table === "clips").map((o) => o.action)).toContain("delete");
  });

  it("when the map has an unsaved clip of it already, items move there and this one goes", async () => {
    respond = (op) => {
      if (op.table === "account_map_items") return { data: [{ map_id: "m1" }] };
      if (op.action === "update" && "saved_at" in (op.payload as Row))
        return { error: { code: "23505", message: "duplicate key" } };
      if (op.columns === "source_type, external_id")
        return { data: { source_type: "youtube", external_id: "v" } };
      if (op.columns === "id" && op.action === "select") return { data: { id: "c2" } };
      return { data: clip };
    };
    expect((await ways[0][1]()).status).toBe(200);
    expect(db.written("account_map_items")).toEqual([{ clip_id: "c2" }]);
    expect(db.written("clips").at(-1)).toEqual({ deleted_at: expect.any(String) });
  });
});
