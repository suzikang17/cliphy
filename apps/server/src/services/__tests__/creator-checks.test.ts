import { describe, expect, it, vi } from "vitest";
import { parsePlacement } from "../map-placement.js";

vi.mock("../../lib/supabase.js", () => ({ supabase: {} }));
const { checkSince, isDue, newVideos } = await import("../creator-checks.js");

const now = Date.parse("2026-12-31T12:00:00Z");
const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();

describe("isDue", () => {
  it("daily: again the next morning, though the last check ended a little later in the day", () => {
    expect(isDue("daily", ago(23.5), now)).toBe(true);
    expect(isDue("daily", ago(3), now)).toBe(false);
  });
  it("weekly: again on the seventh morning", () => {
    expect(isDue("weekly", ago(24 * 6), now)).toBe(false);
    expect(isDue("weekly", ago(24 * 7 - 0.5), now)).toBe(true);
  });
  it("off is never due; one never read is due at once", () => {
    expect(isDue("off", null, now)).toBe(false);
    expect(isDue("daily", null, now)).toBe(true);
  });
});

it("checkSince goes back to the day before the last read, so none falls between two", () => {
  expect(checkSince({ checked_at: "2026-12-30T12:05:00Z", ready_at: "2026-12-01T00:00:00Z" })).toBe(
    "2026-12-29T12:05:00.000Z",
  );
  expect(checkSince({ checked_at: null, ready_at: "2026-12-20T00:00:00Z" })).toBe(
    "2026-12-19T00:00:00.000Z",
  );
});

describe("newVideos", () => {
  const video = (videoId: string, title: string, publishedAt: string, isShort = false) => ({
    videoId,
    title,
    publishedAt,
    isShort,
  });
  it("keeps full videos since then that the map has not, a re-upload counted as held", () => {
    const rows = newVideos(
      [
        video("a", "New one", "2026-12-31T01:00:00Z"),
        video("b", "Held", "2026-12-31T01:00:00Z"),
        video("c", "A short", "2026-12-31T01:00:00Z", true),
        video("d", "Old", "2026-11-01T01:00:00Z"),
        video("e", "[NO ADS] Known title", "2026-12-31T01:00:00Z"),
      ],
      { since: "2026-12-29T00:00:00Z", ids: new Set(["b"]), titles: ["Known title"] },
    );
    expect(rows.map((r) => r.item_id)).toEqual(["a"]);
    expect(rows[0]).toMatchObject({
      kind: "video",
      title: "New one",
      url: "https://www.youtube.com/watch?v=a",
      published_at: "2026-12-31T01:00:00.000Z",
      thumbnail_url: "https://i.ytimg.com/vi/a/hqdefault.jpg",
    });
  });
});

describe("parsePlacement", () => {
  const keys = new Set(["i1", "i2"]);
  it("keeps real items and real ideas, and leaves the rest out", () => {
    const raw = JSON.stringify({
      items: [
        { item: 1, idea: "i2" },
        { item: 2, idea: "none" },
        { item: 9, idea: "i1" },
        { item: 3, idea: "i7" },
      ],
    });
    expect([...parsePlacement(raw, 3, keys)]).toEqual([[1, "i2"]]);
  });
  it("an unreadable answer places nothing", () => {
    expect(parsePlacement("sorry", 3, keys).size).toBe(0);
  });
});
