import { describe, expect, it } from "vitest";
import { homeWeekLine, newForYou, weekRange } from "../week";

const base = { enabled: true, digestDate: null, items: [], recap: null, episodes: [] };
const video = (id: string, keptClipId: string | null = null) => ({ id, keptClipId });
const episode = { kind: "episode", id: "e1" };
const recap = { weekStart: "2026-12-20", weekEnd: "2026-12-27" };

describe("your week", () => {
  it("names its days, the month once when both are in it", () => {
    expect(weekRange("2026-12-20", "2026-12-27")).toBe("Dec 20 – 27");
    expect(weekRange("2026-12-27", "2027-01-03")).toBe("Dec 27 – Jan 3");
  });
  it("counts what is still to save or skip", () => {
    expect(
      newForYou({ ...base, items: [video("a"), video("b", "c1")], episodes: [episode] } as never),
    ).toBe(2);
  });
  it("takes an answer from a server that doesn't know episodes yet", () => {
    expect(newForYou({ enabled: true, digestDate: null, items: [] } as never)).toBe(0);
  });
  it("has one line on Home, whatever there is", () => {
    expect(homeWeekLine(null)).toBe("What you saved, and what to open next");
    expect(homeWeekLine({ ...base, recap } as never)).toBe("Dec 20 – 27");
    expect(homeWeekLine({ ...base, recap, items: [video("a")] } as never)).toBe(
      "Dec 20 – 27 · 1 new for you",
    );
    expect(homeWeekLine({ ...base, enabled: false, episodes: [episode] } as never)).toBe(
      "1 new for you",
    );
  });
});
