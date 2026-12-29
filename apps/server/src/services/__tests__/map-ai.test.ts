import { describe, expect, it, vi } from "vitest";

vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));

const { mapRequest, parseMapGrouping, parseTopics, readJson, topicsRequest } =
  await import("../map-ai.js");

describe("readJson", () => {
  it("reads the object out of an answer", () => {
    expect(readJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(readJson("no json")).toBeNull();
  });
});

describe("parseMapGrouping", () => {
  const answer = JSON.stringify({
    thesis: "Boring businesses win.",
    ideas: [
      {
        title: "News",
        point: "x",
        mainPoints: [],
        items: [5],
        aside: true,
        startWith: [],
        tryIt: "ignored",
      },
      {
        title: "Local services",
        point: "Sell to local businesses.",
        mainPoints: ["Call them", ""],
        items: [1, 2, 2, 99],
        aside: false,
        startWith: [
          { item: 2, why: "Clearest" },
          { item: 3, why: "Not in this idea" },
        ],
        tryIt: "Plan for [my town]",
      },
      {
        title: "Overlap",
        point: "y",
        mainPoints: [],
        items: [1],
        aside: false,
        startWith: [],
        tryIt: "",
      },
      {
        title: "Second",
        point: "z",
        mainPoints: ["a"],
        items: [3, 4],
        aside: false,
        startWith: [],
        tryIt: "",
      },
    ],
  });

  it("keeps each item in one idea, asides last", () => {
    const g = parseMapGrouping(answer, 5)!;
    expect(g.thesis).toBe("Boring businesses win.");
    expect(g.ideas.map((i) => [i.key, i.title, i.itemCount, i.aside])).toEqual([
      ["i1", "Local services", 2, false],
      ["i2", "Second", 2, false],
      ["i3", "News", 1, true],
    ]);
    expect(g.ideas[0].mainPoints).toEqual(["Call them"]);
    expect(g.ideas[0].tryIt).toBe("Plan for [my town]");
    expect(g.ideas[2].tryIt).toBeNull();
    expect(g.startRefs.get("i1")).toEqual([{ ref: 2, why: "Clearest" }]);
    expect(g.assignment.get(1)).toBe("i1");
    expect(g.assignment.get(5)).toBe("i3");
  });

  it("refuses an answer it can't read", () => {
    expect(parseMapGrouping("sorry", 5)).toBeNull();
    expect(parseMapGrouping(JSON.stringify({ thesis: "t", ideas: [] }), 5)).toBeNull();
  });

  it("numbers the items in the request", () => {
    const r = mapRequest("Paul", "posts", [
      { ref: 1, title: null, text: "Hi\nthere", likes: 3, views: null },
    ]);
    expect(r).toContain("1 posts by Paul");
    expect(r).toContain("[1] (3 likes) Hi there");
  });
});

describe("parseTopics", () => {
  it("keeps topics with clips, each clip once", () => {
    const raw = JSON.stringify({
      topics: [
        { title: "Local", summary: "s", agree: "", differ: "d", clips: [1, 2, 3] },
        { title: "Tiny", summary: "s", agree: "", differ: "", clips: [3, 4] },
        { title: "Rest", summary: "s", agree: "a", differ: "", clips: [4, 5] },
      ],
    });
    const t = parseTopics(raw, 5)!;
    expect(t.map((x) => [x.title, x.refs])).toEqual([
      ["Local", [1, 2, 3]],
      ["Rest", [4, 5]],
    ]);
    expect(t[0].agree).toBeNull();
    expect(t[0].differ).toBe("d");
  });
  it("writes the clip list", () => {
    expect(
      topicsRequest([{ ref: 1, kind: "tweet", title: "T", author: "@a", text: "body" }]),
    ).toContain("[1] (tweet · @a) T: body");
  });
});
