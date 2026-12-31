import { describe, expect, it } from "vitest";
import { parseThreadSummary } from "../thread-summary.js";

describe("a thread's summary", () => {
  it("says what people agree on and where they don't", () => {
    expect(
      parseThreadSummary(
        JSON.stringify({ summary: "Buy used.", agree: ["Check the outlet", ""], differ: ["Size"] }),
      ),
    ).toEqual({
      summary: "Buy used.",
      keyPoints: ["Check the outlet"],
      timestamps: [],
      contextSection: { title: "Where they disagree", icon: "", items: ["Size"] },
    });
  });
  it("leaves out a disagreement there isn't, and an answer that can't be read", () => {
    expect(parseThreadSummary('{"summary":"All one mind.","agree":[],"differ":[]}')).toEqual({
      summary: "All one mind.",
      keyPoints: [],
      timestamps: [],
    });
    expect(parseThreadSummary("sorry")).toBeNull();
  });
});
