import { describe, expect, it } from "vitest";
import { parseWeekWords, weekRequest } from "../week-words.js";

const item = (id: string, over = {}) => ({
  id,
  kind: "web",
  title: `Title ${id}`,
  author: null,
  text: "What it says",
  saved: true,
  opened: false,
  unread: true,
  ...over,
});

describe("the week's words", () => {
  it("tells the model what was saved, opened and still unread", () => {
    const req = weekRequest([item("a"), item("b", { saved: false, opened: true, unread: false })]);
    expect(req).toContain("[1] (saved this week, unread)");
    expect(req).toContain("[2] (opened this week)");
  });
  it("keeps picks that are unread clips on the list, once each", () => {
    const items = [item("a"), item("b", { unread: false })];
    const raw = JSON.stringify({
      intro: " Pricing, mostly. ",
      openFirst: [
        { item: 1, why: "Short and concrete" },
        { item: 1, why: "again" },
        { item: 2, why: "read already" },
        { item: 9, why: "not there" },
      ],
    });
    expect(parseWeekWords(raw, items)).toEqual({
      intro: "Pricing, mostly.",
      openFirst: [{ id: "a", why: "Short and concrete" }],
    });
  });
});
