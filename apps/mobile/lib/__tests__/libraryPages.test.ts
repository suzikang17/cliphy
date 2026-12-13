import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { Summary } from "@cliphy/shared";
import { appendPage, nearEnd, replaceFirstPage } from "../libraryPages";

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
