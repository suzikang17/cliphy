import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

import { noteBadge } from "../libraryLayout";

describe("note badge", () => {
  beforeEach(() => {
    layer("unit");
    epic("Mobile");
    feature("Library");
  });

  it("🎙️ and the length for a voice note, 📝 for a written one", () => {
    expect(noteBadge("voice", 4)).toBe("🎙️ 0:04");
    expect(noteBadge("voice", undefined)).toBe("🎙️");
    expect(noteBadge("note")).toBe("📝");
  });
});
