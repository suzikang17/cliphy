import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { Summary } from "@cliphy/shared";
import { appendPage, grouped, libraryChange, nearEnd, replaceFirstPage } from "../libraryPages";

const clip = (id: string, createdAt: string) => ({ id, createdAt }) as Summary;
const ids = (list: Summary[]) => list.map((c) => c.id);

describe("library pages", () => {
  beforeEach(() => {
    layer("unit");
    epic("Mobile");
    feature("Library");
  });

  it("adds the next page below, dropping a clip already shown", () => {
    const shown = [clip("c", "03"), clip("b", "02")];
    const page = [clip("b", "02"), clip("a", "01")];
    expect(ids(appendPage(shown, page))).toEqual(["c", "b", "a"]);
  });

  it("a fresh first page goes on top, keeping what was scrolled to below it", () => {
    const shown = [clip("c", "03"), clip("b", "02"), clip("a", "01")];
    const first = [clip("new", "04"), clip("c", "03")];
    expect(ids(replaceFirstPage(shown, first, true))).toEqual(["new", "c", "b", "a"]);
  });

  it("when the first page is everything, it is the list (a deleted clip goes)", () => {
    const shown = [clip("c", "03"), clip("gone", "02")];
    expect(ids(replaceFirstPage(shown, [clip("c", "03")], false))).toEqual(["c"]);
  });

  it("loads more as the end comes into view", () => {
    const at = (y: number) => ({
      layoutMeasurement: { height: 800 },
      contentOffset: { y },
      contentSize: { height: 4000 },
    });
    expect(nearEnd(at(1000))).toBe(false);
    expect(nearEnd(at(2500))).toBe(true);
  });
});

describe("libraryChange", () => {
  const change = (eventType: string, saved_at?: string | null) => ({
    eventType,
    new: saved_at === undefined ? { id: "a" } : { id: "a", saved_at },
    old: { id: "a" },
  });

  it("ignores what only a map holds", () => {
    expect(libraryChange(change("INSERT", null))).toBe("ignore");
    expect(libraryChange(change("UPDATE", null))).toBe("ignore");
  });

  it("reads the list again for a saved clip, and for a server without saved_at", () => {
    expect(libraryChange(change("INSERT", "2026-12-31"))).toBe("refetch");
    expect(libraryChange(change("UPDATE", "2026-12-31"))).toBe("refetch");
    expect(libraryChange(change("INSERT"))).toBe("refetch");
    expect(libraryChange(change("UPDATE"))).toBe("refetch");
  });

  it("takes a deleted clip off", () => {
    expect(libraryChange({ eventType: "DELETE", new: {}, old: { id: "a" } })).toBe("remove");
  });

  it("takes a listed clip off when it goes back to being only a map's", () => {
    expect(libraryChange(change("UPDATE", null), (id) => id === "a")).toBe("remove");
    expect(libraryChange(change("UPDATE", null), () => false)).toBe("ignore");
  });
});

describe("grouped", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs at once, then once more for everything within the second", () => {
    const fn = vi.fn();
    const g = grouped(fn, 1000);
    g.run();
    expect(fn).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 300; i++) g.run();
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(2);
    g.run();
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("runs nothing after cancel", () => {
    const fn = vi.fn();
    const g = grouped(fn, 1000);
    g.run();
    g.run();
    g.cancel();
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

it("replaceFirstPage goes by when clips were saved: one a map made long ago can be on top", () => {
  const c = (id: string, createdAt: string, savedAt: string) =>
    ({ id, createdAt, savedAt }) as Summary;
  const first = [c("new", "2026-01-01", "2026-12-31")];
  const below = c("old", "2026-12-01", "2026-12-01");
  expect(replaceFirstPage([below], first, true).map((x) => x.id)).toEqual(["new", "old"]);
});
