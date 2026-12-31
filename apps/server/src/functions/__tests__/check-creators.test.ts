import { beforeEach, describe, expect, it, vi } from "vitest";
import { eqValue, makeDb, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// The morning check of followed creators: who is due, and what one check adds.

type Row = Record<string, unknown>;
type Handler = (ctx: unknown) => Promise<unknown>;
let db: FakeDb;
let map: Row;
let held: Row[];
let settings: Row[];
let plan: string;
const send = vi.fn<(events: unknown) => Promise<void>>(async () => undefined);

vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
vi.mock("../../lib/jobs.js", () => ({
  jobs: { define: (_c: unknown, fn: Handler) => fn, send: (e: unknown) => send(e) },
  NonRetriableError: class extends Error {},
}));
const startRun = vi.fn();
const datasetItems = vi.fn();
vi.mock("../../services/apify.js", () => ({
  ACTORS: { tweets: "tweets", transcripts: "transcripts", redditUser: "reddit" },
  apifyConfigured: () => true,
  startRun: (...a: unknown[]) => startRun(...a),
  getRun: vi.fn(),
  runFinished: () => true,
  datasetItems: (...a: unknown[]) => datasetItems(...a),
}));
const linkClips = vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => new Map());
vi.mock("../../services/map-clips.js", () => ({
  linkClips: (...a: unknown[]) => linkClips(...a),
  dropUnsaved: vi.fn(),
  heldTranscripts: vi.fn(async () => new Map()),
  keepTranscripts: vi.fn(),
  timedTranscript: vi.fn(),
  transcriptsOf: vi.fn(async () => new Map()),
  withTranscript: vi.fn(async () => new Set()),
}));
vi.mock("../../services/map-threads.js", () => ({
  threadCandidates: () => [],
  readThread: vi.fn(),
  applyThreads: vi.fn(),
}));
const placeItems = vi.fn();
vi.mock("../../services/map-ai.js", () => ({
  videoNote: vi.fn(),
  placeItems: (...a: unknown[]) => placeItems(...a),
}));

const { checkCreatorsCron, checkCreator } = await import("../check-creators.js");
const step = { run: async (_n: string, fn: () => unknown) => fn(), sleep: async () => {} };
const morning = () => (checkCreatorsCron as unknown as Handler)({ step });
const check = () =>
  (checkCreator as unknown as Handler)({ event: { data: { mapId: "m1", userId: "u1" } }, step });

const tweet = (id: string, text = "Hello") => ({
  id,
  text,
  createdAt: "2026-12-31T09:00:00Z",
  author: { userName: "alex" },
});
const mapWrites = () => db.written("account_maps", "update") as Row[];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-31T12:00:00Z") });
  plan = "pro";
  settings = [];
  held = [];
  map = {
    id: "m1",
    user_id: "u1",
    platform: "x",
    handle: "alex",
    name: "Alex",
    url: "https://x.com/alex",
    scope: { mode: "latest", count: 100 },
    skip_replies: true,
    followed: true,
    status: "ready",
    checked_at: "2026-12-30T12:02:00Z",
    ready_at: "2026-12-20T00:00:00Z",
    ideas: [{ key: "i1", title: "Sell one thing", point: "One offer.", itemCount: 4 }],
    cost_usd: 1,
  };
  db = makeDb((op: Op) => {
    if (op.table === "users")
      return { data: op.single ? { plan } : plan === "pro" ? [{ id: "u1" }] : [] };
    if (op.table === "user_settings") return { data: op.single ? (settings[0] ?? null) : settings };
    if (op.table === "account_maps" && op.action === "select")
      return { data: op.single ? map : [map] };
    if (op.table === "account_map_items" && op.action === "select")
      return { data: held, count: eqValue(op, "idea_key") ? 5 : 101 };
    return {};
  });
  startRun.mockResolvedValue({ id: "r", datasetId: "d", status: "SUCCEEDED", usd: 0.004 });
  datasetItems.mockResolvedValue([tweet("1"), tweet("2")]);
  placeItems.mockResolvedValue(new Map([[1, "i1"]]));
});

describe("the morning", () => {
  it("starts a check for each followed creator that is due", async () => {
    await morning();
    expect(send).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "creator/check.requested",
        data: { mapId: "m1", userId: "u1" },
      }),
    ]);
    const asked = db.ops.find((o) => o.table === "account_maps");
    expect(asked?.filters).toContainEqual(["eq", "followed", true]);
    expect(asked?.filters).toContainEqual(["eq", "status", "ready"]);
  });
  it("waits a week for someone on weekly, and never starts for off", async () => {
    settings = [{ user_id: "u1", creator_checks: "weekly" }];
    await morning();
    settings = [{ user_id: "u1", creator_checks: "off" }];
    await morning();
    expect(send).not.toHaveBeenCalled();
  });
  it("leaves out someone no longer on Pro", async () => {
    plan = "free";
    await morning();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("one check", () => {
  it("asks X by date: by the exact time it answers with nothing", async () => {
    await check();
    const search = (startRun.mock.calls[0][1] as { searchTerms: string[] }).searchTerms[0];
    expect(search).toBe("from:alex since:2026-12-29 -filter:replies -filter:retweets");
  });

  it("adds only posts the map has not, marked new, under the idea they belong to", async () => {
    held = [{ item_id: "1" }];
    await check();
    const added = (db.written("account_map_items", "upsert") as Row[][])[0];
    expect(added.map((r) => [r.item_id, r.unseen, r.found_at])).toEqual([
      ["2", true, "2026-12-31T12:00:00.000Z"],
    ]);
    expect(db.written("account_map_items", "update")).toContainEqual({ idea_key: "i1" });
    expect(linkClips).toHaveBeenCalled();
    const last = mapWrites().at(-1);
    expect(last).toMatchObject({ checked_at: "2026-12-31T12:00:00.000Z", item_count: 101 });
    expect((last?.ideas as Row[])[0]).toMatchObject({ key: "i1", itemCount: 5 });
  });

  it("with nothing new, only notes that it looked", async () => {
    datasetItems.mockResolvedValue([]);
    await check();
    expect(db.written("account_map_items")).toEqual([]);
    expect(placeItems).not.toHaveBeenCalled();
    expect(mapWrites()).toEqual([{ checked_at: "2026-12-31T12:00:00.000Z" }]);
  });

  it("keeps the new posts when they can't be placed", async () => {
    placeItems.mockRejectedValue(new Error("Claude is down"));
    await check();
    expect(db.written("account_map_items", "upsert")).toHaveLength(1);
    expect(mapWrites().at(-1)).toMatchObject({ item_count: 101 });
  });

  it("does nothing for one unfollowed since", async () => {
    map.followed = false;
    await check();
    expect(startRun).not.toHaveBeenCalled();
    expect(mapWrites()).toEqual([]);
  });
});

describe("a Reddit user", () => {
  const comment = (n: number, at = "2026-12-31T09:00:00Z") => ({
    _status: "found",
    name: `t1_${n}`,
    body: `Answer ${n}`,
    link_title: "First kiln?",
    permalink: `/r/Pottery/comments/z/first_kiln/${n}/`,
    createdAt: at,
  });
  const asked = () => startRun.mock.calls.map((c) => (c[1] as Row).maxItemsPerUser);
  beforeEach(() => Object.assign(map, { platform: "reddit", handle: "maren" }));

  it("reads only the latest few, and keeps those since the last look", async () => {
    datasetItems.mockResolvedValue([comment(1), comment(2, "2026-12-01T09:00:00Z")]);
    await check();
    expect(asked()).toEqual([10]);
    const added = (db.written("account_map_items", "upsert") as Row[][])[0];
    expect(added.map((r) => [r.item_id, r.kind, r.unseen])).toEqual([["t1_1", "comment", true]]);
  });
  it("reads further back when all of those are new", async () => {
    datasetItems.mockResolvedValue(Array.from({ length: 10 }, (_, i) => comment(i)));
    await check();
    expect(asked()).toEqual([10, 50]);
  });
});
