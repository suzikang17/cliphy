import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Summary } from "@cliphy/shared";
import { applyLiveClip, leftLibrary } from "../liveClips";

const on = vi.fn();
const channel = { on, subscribe: vi.fn() };
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    channel: () => channel,
    removeChannel: vi.fn(),
    realtime: { setAuth: vi.fn() },
  }),
}));

const clip = (id: string, day: number, extra: Partial<Summary> = {}): Summary =>
  ({
    id,
    status: "completed",
    tags: [],
    createdAt: `2026-12-${day}T00:00:00Z`,
    ...extra,
  }) as Summary;
const ids = (list: Summary[]) => list.map((s) => s.id);

describe("live clips", () => {
  beforeEach(() => {
    on.mockReset().mockReturnValue(channel);
  });

  it("listens to the clips table, and tells a clip that left the Library from one that changed", async () => {
    const { startRealtimeSubscription } = await import("../supabase");
    const changed = vi.fn();
    const gone = vi.fn();
    startRealtimeSubscription("u1", { onChange: changed, onGone: gone });
    expect(on.mock.calls.map(([, o]) => [o.event, o.table])).toEqual([
      ["INSERT", "clips"],
      ["UPDATE", "clips"],
    ]);
    const send = on.mock.calls[1][2] as (p: { new: Record<string, unknown> }) => void;
    send({ new: { id: "a", status: "completed", created_at: "2026-12-01T00:00:00Z" } });
    send({ new: { id: "b", archived_at: "2026-12-02T00:00:00Z" } });
    expect(changed.mock.calls.map(([s]) => s.id)).toEqual(["a"]);
    expect(gone.mock.calls).toEqual([["b"]]);
  });

  it("dates a clip by when it was saved", async () => {
    const { toSummary } = await import("../supabase");
    expect(toSummary({ created_at: "2026-12-01", saved_at: "2026-12-05" }).createdAt).toBe(
      "2026-12-05",
    );
    expect(toSummary({ created_at: "2026-12-01" }).createdAt).toBe("2026-12-01");
  });

  it("knows what left the Library; a server without saved_at says nothing about it", () => {
    expect(leftLibrary({ deleted_at: "x" })).toBe(true);
    expect(leftLibrary({ archived_at: "x" })).toBe(true);
    expect(leftLibrary({ saved_at: null })).toBe(true);
    expect(leftLibrary({ deleted_at: null, archived_at: null })).toBe(false);
  });

  it("puts a new clip in its place and leaves an older, unlisted one out", () => {
    const list = [clip("c", 20), clip("a", 10)];
    expect(ids(applyLiveClip(list, clip("new", 25)))).toEqual(["new", "c", "a"]);
    expect(ids(applyLiveClip(list, clip("mid", 15)))).toEqual(["c", "mid", "a"]);
    expect(applyLiveClip(list, clip("old", 1))).toBe(list);
    expect(ids(applyLiveClip([], clip("first", 1)))).toEqual(["first"]);
  });

  it("keeps a summary the update dropped, and ignores an update that arrives late", () => {
    const summaryJson = { summary: "s", keyPoints: [], timestamps: [] } as Summary["summaryJson"];
    const list = [clip("a", 10, { summaryJson })];
    const [merged] = applyLiveClip(list, clip("a", 10, { videoTitle: "T" }));
    expect(merged).toMatchObject({ videoTitle: "T", summaryJson });
    expect(applyLiveClip(list, clip("a", 10, { status: "processing" }))).toBe(list);
  });
});
