import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeDb, type FakeDb, type Op } from "../../test/fakeSupabase.js";

// What "Your week" says: what was saved, what grew, who was added, what waits.

let db: FakeDb;
vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
const weekWords = vi.fn();
vi.mock("../week-words.js", () => ({
  OPEN_FIRST: 5,
  weekWords: (...a: unknown[]) => weekWords(...a),
}));

const { firstSentence, gatherWeek, grownTopics, recapLine, writeRecap } =
  await import("../recap.js");

const NOW = Date.parse("2026-12-27T15:00:00Z");
const clip = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  source_type: "web",
  video_title: `Title ${id}`,
  saved_at: "2026-12-25T10:00:00Z",
  read_at: null,
  archived_at: null,
  summary_json: { summary: `About ${id}` },
  ...over,
});
const topic = (key: string, clipIds: string[]) => ({
  key,
  title: `Topic ${key}`,
  clipIds,
  clipCount: clipIds.length,
});

let touched: unknown[];
let waiting: unknown[];
let topics: unknown[];
let maps: unknown[];
beforeEach(() => {
  vi.clearAllMocks();
  touched = [
    clip("new"),
    clip("old-opened", { saved_at: "2026-11-01T10:00:00Z", read_at: "2026-12-26T10:00:00Z" }),
  ];
  waiting = [clip("new"), clip("older", { saved_at: "2026-12-10T10:00:00Z" })];
  topics = [topic("one", ["x"]), topic("two", ["new", "x"])];
  maps = [
    {
      id: "m1",
      platform: "x",
      handle: "maren",
      name: "Maren Holt",
      avatar_url: null,
      thesis: "One offer beats nine. The rest is upkeep.",
      created_at: "2026-12-24T10:00:00Z",
    },
  ];
  db = makeDb((op: Op) => {
    if (op.table === "clips" && op.columns === "id")
      return { data: touched.length ? [{ id: "new" }] : [] };
    if (op.table === "clips")
      return { data: op.filters.some(([m]) => m === "or") ? touched : waiting };
    if (op.table === "library_topics") return { data: { topics } };
    if (op.table === "account_maps") return { data: maps };
    return undefined;
  });
  weekWords.mockResolvedValue({
    intro: "You kept coming back to pricing.",
    openFirst: [{ id: "older", why: "The shortest case for one offer" }],
  });
});

describe("grownTopics", () => {
  it("counts this week's clips in each topic, the most first, five at most", () => {
    const many = Array.from({ length: 7 }, (_, i) => topic(`t${i}`, ["a"]));
    const grown = grownTopics(
      [topic("none", ["z"]), ...many, topic("big", ["a", "b"])] as never,
      new Set(["a", "b"]),
    );
    expect(grown).toHaveLength(5);
    expect(grown[0]).toEqual({ key: "big", title: "Topic big", count: 2 });
    expect(grown.some((t) => t.key === "none")).toBe(false);
  });
});

describe("firstSentence", () => {
  it("is a creator's idea in one line", () => {
    expect(firstSentence("One offer beats nine. The rest is upkeep.")).toBe(
      "One offer beats nine.",
    );
    expect(firstSentence("Charge $1.5k, not $900")).toBe("Charge $1.5k, not $900");
    expect(firstSentence(null)).toBe("");
  });
});

describe("the week", () => {
  it("holds what was saved, opened, added and left unread", async () => {
    const week = await gatherWeek("u1", NOW);
    const recap = await writeRecap(week);
    expect(recap).toEqual({
      weekStart: "2026-12-20",
      weekEnd: "2026-12-27",
      intro: "You kept coming back to pricing.",
      saved: 1,
      topics: [{ key: "two", title: "Topic two", count: 1 }],
      creators: [
        {
          mapId: "m1",
          platform: "x",
          handle: "maren",
          name: "Maren Holt",
          avatarUrl: null,
          idea: "One offer beats nine.",
        },
      ],
      openFirst: [{ clipId: "older", why: "The shortest case for one offer" }],
    });
  });
  it("still has a short list when the words can't be written", async () => {
    weekWords.mockRejectedValue(new Error("busy"));
    waiting = Array.from({ length: 9 }, (_, i) => clip(`w${i}`));
    const recap = await writeRecap(await gatherWeek("u1", NOW));
    expect(recap.intro).toBe("");
    expect(recap.openFirst).toHaveLength(5);
    expect(recap.openFirst[0]).toEqual({ clipId: "w0", why: "" });
  });
  it("asks for no words about a week with nothing in it", async () => {
    touched = [];
    waiting = [];
    maps = [];
    const recap = await writeRecap(await gatherWeek("u1", NOW));
    expect(weekWords).not.toHaveBeenCalled();
    expect(recapLine(recap, 0)).toBeNull();
  });
});

describe("recapLine", () => {
  const base = { saved: 0, creators: [], openFirst: [] };
  it("says what the week holds", () => {
    expect(recapLine({ ...base, saved: 12, creators: [{}, {}] } as never, 1)).toBe(
      "12 clips saved, 2 creators added, 1 new video for you",
    );
    expect(recapLine({ ...base, saved: 1 } as never, 0)).toBe("1 clip saved");
    expect(recapLine({ ...base, openFirst: [{}, {}] } as never, 0)).toBe(
      "2 unread clips worth opening",
    );
  });
});
