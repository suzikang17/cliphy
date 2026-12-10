import { describe, expect, it } from "vitest";
import { reviewQueue } from "../review";
import type { Summary } from "../types";
const clip = (id: string, extra = {}) =>
  ({ id, status: "completed", createdAt: "2026-01-01", category: "reading", ...extra }) as Summary;
describe("review queue", () => {
  it("prioritizes a chosen next step and ideas while hiding done and snoozed clips", () => {
    const clips = [
      clip("read"),
      clip("idea", { category: "idea" }),
      clip("planned"),
      clip("done"),
      clip("later"),
    ];
    const result = reviewQueue(
      clips,
      [
        { clip_id: "planned", state: "planned", next_step: "Ask one customer", revisit_at: null },
        { clip_id: "done", state: "done", next_step: "", revisit_at: null },
        { clip_id: "later", state: "later", next_step: "", revisit_at: "2026-12-20" },
      ],
      Date.parse("2026-12-09"),
    );
    expect(result.map((r) => r.clip.id)).toEqual(["planned", "idea", "read"]);
  });
  it("brings a snoozed item back when due", () => {
    expect(
      reviewQueue(
        [clip("a")],
        [{ clip_id: "a", state: "later", next_step: "", revisit_at: "2026-12-01" }],
        Date.parse("2026-12-09"),
      ),
    ).toHaveLength(1);
  });
});
