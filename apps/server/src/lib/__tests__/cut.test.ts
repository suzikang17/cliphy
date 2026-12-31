import { describe, expect, it } from "vitest";
import { cut } from "../cut.js";

describe("cut", () => {
  it("cuts at the length asked for", () => {
    expect(cut("abcdef", 3)).toBe("abc");
    expect(cut("abc", 3)).toBe("abc");
  });
  it("leaves out an emoji it would cut in half, and keeps one that fits", () => {
    expect(cut("ab😀c", 3)).toBe("ab");
    expect(cut("ab😀c", 4)).toBe("ab😀");
  });
});
