import { beforeEach, describe, expect, it, vi } from "vitest";
import { json, makeDb, passAuth, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// Following a creator, and what is new from them.

type Row = Record<string, unknown>;
let db: FakeDb;
let map: Row | null;
let settings: Row | null;
let plan: string;
let following: number;
vi.mock("../../lib/supabase.js", () => ({
  supabase: { from: (t: string) => db.from(t), rpc: vi.fn() },
}));
const send = vi.fn();
vi.mock("../../lib/jobs.js", () => ({ jobs: { send: (...a: unknown[]) => send(...a) } }));
vi.mock("../../middleware/auth.js", () => passAuth);

const { mapRoutes, FOLLOW_MAX } = await import("../maps.js");
const follow = (followed: unknown) => mapRoutes.request("/m1", json("PATCH", { followed }));
const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  plan = "pro";
  settings = null;
  following = 0;
  map = { id: "m1", platform: "x", status: "ready", ideas: [], ready_at: hours(48) };
  db = makeDb((op: Op) => {
    if (op.table === "users") return { data: { plan } };
    if (op.table === "user_settings") return { data: settings };
    if (op.table === "account_maps") {
      if (op.action === "update" && map) Object.assign(map, op.payload);
      return op.single ? { data: map } : { data: map ? [map] : [], count: following };
    }
    return {
      data: [
        { map_id: "m1", item_id: "9", kind: "tweet", url: "u", text: "New", unseen: true },
        { map_id: "m1", item_id: "8", kind: "tweet", url: "u", text: "Seen", unseen: false },
      ].filter((r) => !op.filters.some(([, c, v]) => c === "unseen" && v !== r.unseen)),
    };
  });
});

describe("PATCH /maps/:id", () => {
  it("follows, and looks straight away when the map is a day old", async () => {
    const body = await (await follow(true)).json();
    expect(body).toMatchObject({ map: { followed: true }, checking: true });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "creator/check.requested",
        data: { mapId: "m1", userId: "test-user-id" },
      }),
    );
  });
  it("does not look when it was read today, or with checks off", async () => {
    map!.checked_at = hours(2);
    expect((await (await follow(true)).json()).checking).toBe(false);
    map!.checked_at = null;
    settings = { creator_checks: "off" };
    await follow(true);
    expect(send).not.toHaveBeenCalled();
  });
  it("unfollows, on any plan", async () => {
    plan = "free";
    expect((await (await follow(false)).json()).map.followed).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it("following needs Pro, a real answer and room", async () => {
    expect((await follow("yes")).status).toBe(400);
    following = FOLLOW_MAX;
    expect((await follow(true)).status).toBe(400);
    plan = "free";
    expect((await follow(true)).status).toBe(402);
    map = null;
    plan = "pro";
    following = 0;
    expect((await follow(true)).status).toBe(404);
  });
});

it("the list says how many are new from each", async () => {
  const { maps } = await (await mapRoutes.request("/")).json();
  expect(maps[0]).toMatchObject({ id: "m1", newCount: 1, followed: false, checkedAt: null });
});

it("a creator's page has what was found lately, the new ones marked, and how often it looks", async () => {
  settings = { creator_checks: "weekly" };
  const body = await (await mapRoutes.request("/m1")).json();
  expect(body.checks).toBe("weekly");
  expect(body.latest.map((i: Row) => [i.id, i.isNew])).toEqual([
    ["9", true],
    ["8", undefined],
  ]);
});

it("POST /maps/:id/seen clears what was new, on her own map only", async () => {
  expect((await mapRoutes.request("/m1/seen", json("POST"))).status).toBe(200);
  expect(db.written("account_map_items", "update")).toEqual([{ unseen: false }]);
  map = null;
  expect((await mapRoutes.request("/m1/seen", json("POST"))).status).toBe(404);
});
