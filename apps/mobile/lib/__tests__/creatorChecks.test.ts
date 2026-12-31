import { describe, expect, it } from "vitest";
import type { AccountMap } from "@cliphy/shared";
import { checksLine, newLabel } from "../creatorChecks";

const now = new Date(2026, 11, 31, 12);
const map = (over: Partial<AccountMap> = {}) =>
  ({ followed: true, checkedAt: null, ...over }) as AccountMap;

describe("checksLine", () => {
  it("says how often a followed creator is checked, and when last", () => {
    expect(checksLine(map(), "daily", now)).toBe("Checked daily");
    const checkedAt = new Date(2026, 11, 30, 9).toISOString();
    expect(checksLine(map({ checkedAt }), "weekly", now)).toBe("Checked weekly · last yesterday");
  });
  it("says when checks are off, and that one not followed isn't checked", () => {
    expect(checksLine(map(), "off", now)).toBe("Checks are off in Settings");
    expect(checksLine(map({ followed: false }), "daily", now)).toBe("Not checked for new posts");
  });
  it("a server without checks yet reads as daily", () => {
    expect(checksLine(map(), undefined, now)).toBe("Checked daily");
  });
});

it("newLabel counts what is new, and is nothing for none or an older server", () => {
  expect(newLabel({ newCount: 3 })).toBe("3 new");
  expect(newLabel({ newCount: 0 })).toBeUndefined();
  expect(newLabel({})).toBeUndefined();
});
