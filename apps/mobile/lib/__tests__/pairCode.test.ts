import { describe, expect, it } from "vitest";
import { formatPairCode, pairCodeComplete } from "../pairCode";

describe("the Mac's pairing code", () => {
  it("is typed in upper case with a dash after four characters", () => {
    expect(formatPairCode("abcd")).toBe("ABCD");
    expect(formatPairCode("abcde")).toBe("ABCD-E");
    expect(formatPairCode("ab cd-ef gh")).toBe("ABCD-EFGH");
  });

  it("keeps eight characters at most, and only letters and digits", () => {
    expect(formatPairCode("ABCD-EFGH-JK!")).toBe("ABCD-EFGH");
  });

  it("is complete at eight characters", () => {
    expect(pairCodeComplete("ABCD-EFG")).toBe(false);
    expect(pairCodeComplete("abcdefgh")).toBe(true);
  });
});
