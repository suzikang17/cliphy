import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

import { feedColumns, noteBadge } from "../libraryLayout";

describe("Library grid", () => {
  beforeEach(() => {
    layer("unit");
    epic("Mobile");
    feature("Library");
  });

  it("two columns on a phone, more in a wide window", () => {
    expect(feedColumns(390)).toBe(2);
    expect(feedColumns(800)).toBe(3);
    expect(feedColumns(1200)).toBe(4);
    expect(feedColumns(1600)).toBe(5);
  });
});

describe("note badge", () => {
  it("🎙️ and the length for a voice note, 📝 for a written one", () => {
    expect(noteBadge("voice", 4)).toBe("🎙️ 0:04");
    expect(noteBadge("voice", undefined)).toBe("🎙️");
    expect(noteBadge("note")).toBe("📝");
  });
});
