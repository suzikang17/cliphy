import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { MapItem } from "@cliphy/shared";
import { parseChatText, parseInline } from "../chatText";
import { askName, chatSuggestions, indexItems, messageSources } from "../mapChat";

beforeEach(async () => {
  await layer("unit");
  await epic("Mobile");
  await feature("Map chat");
});

describe("parseInline", () => {
  it("keeps plain text as one run", () => {
    expect(parseInline("Shops pay monthly.", 0)).toEqual([
      { kind: "text", text: "Shops pay monthly." },
    ]);
  });

  it("splits bold runs", () => {
    expect(parseInline("Sell **local** first", 0)).toEqual([
      { kind: "text", text: "Sell " },
      { kind: "text", text: "local", bold: true },
      { kind: "text", text: " first" },
    ]);
  });

  it("leaves an unclosed ** as text", () => {
    expect(parseInline("a ** b", 0)).toEqual([{ kind: "text", text: "a ** b" }]);
  });

  it("pulls out source marks in range", () => {
    expect(parseInline("Charge monthly [1]. Start small [2].", 2)).toEqual([
      { kind: "text", text: "Charge monthly " },
      { kind: "source", n: 1 },
      { kind: "text", text: ". Start small " },
      { kind: "source", n: 2 },
      { kind: "text", text: "." },
    ]);
  });

  it("reads [1][2] and [1, 2] as two marks", () => {
    expect(parseInline("x [1][2]", 2)).toEqual([
      { kind: "text", text: "x " },
      { kind: "source", n: 1 },
      { kind: "source", n: 2 },
    ]);
    expect(parseInline("x [1, 2]", 2)).toEqual([
      { kind: "text", text: "x " },
      { kind: "source", n: 1 },
      { kind: "source", n: 2 },
    ]);
  });

  it("leaves out-of-range marks as plain text", () => {
    expect(parseInline("See [3] and [0]", 2)).toEqual([{ kind: "text", text: "See [3] and [0]" }]);
    expect(parseInline("See [1, 5]", 2)).toEqual([{ kind: "text", text: "See [1, 5]" }]);
    expect(parseInline("See [1]", 0)).toEqual([{ kind: "text", text: "See [1]" }]);
  });

  it("finds marks inside bold", () => {
    expect(parseInline("**Price high [1]** now", 1)).toEqual([
      { kind: "text", text: "Price high ", bold: true },
      { kind: "source", n: 1 },
      { kind: "text", text: " now" },
    ]);
  });
});

describe("parseChatText", () => {
  it("splits paragraphs on blank lines and joins wrapped lines", () => {
    const blocks = parseChatText("One\ntwo\n\nThree", 0);
    expect(blocks).toEqual([
      { kind: "paragraph", segments: [{ kind: "text", text: "One\ntwo" }] },
      { kind: "paragraph", segments: [{ kind: "text", text: "Three" }] },
    ]);
  });

  it("makes bullet blocks from '- ' lines", () => {
    const blocks = parseChatText(
      "He says:\n- Charge monthly [1]\n- Start **small**\nThen more.",
      1,
    );
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "bullet", "bullet", "paragraph"]);
    expect(blocks[1].segments).toEqual([
      { kind: "text", text: "Charge monthly " },
      { kind: "source", n: 1 },
    ]);
    expect(blocks[2].segments).toEqual([
      { kind: "text", text: "Start " },
      { kind: "text", text: "small", bold: true },
    ]);
  });

  it("does not take a bold line for a bullet", () => {
    expect(parseChatText("**Short answer:** yes", 0)[0].kind).toBe("paragraph");
  });

  it("handles CRLF and empty text", () => {
    expect(parseChatText("a\r\n\r\nb", 0)).toHaveLength(2);
    expect(parseChatText("", 0)).toEqual([]);
  });
});

function item(id: string): MapItem {
  return {
    id,
    kind: "tweet",
    url: `https://x.com/a/status/${id}`,
    title: null,
    text: "A post",
    publishedAt: null,
    likes: 10,
    views: null,
    durationSeconds: null,
    thumbnailUrl: null,
    ideaKey: null,
  };
}

describe("askName", () => {
  it("uses the first word of the name", () => {
    expect(askName("Chris Koerner", "thekoerneroffice")).toBe("Chris");
  });
  it("falls back to the @handle", () => {
    expect(askName(null, "thekoerneroffice")).toBe("@thekoerneroffice");
    expect(askName("  ", "@levelsio")).toBe("@levelsio");
    expect(askName(undefined, undefined)).toBe("");
  });
});

describe("chatSuggestions", () => {
  it("asks about the first idea on the thesis", () => {
    const ideas = [
      { title: "Off topic", aside: true },
      { title: "Selling to local businesses", aside: false },
    ];
    expect(chatSuggestions("Chris", ideas, "x")).toEqual([
      "What's Chris's take on selling to local businesses?",
      "What should I read first?",
      "Where do they contradict themselves?",
    ]);
  });

  it("keeps acronyms and says watch for YouTube", () => {
    expect(chatSuggestions("Chris", [{ title: "AI agents", aside: false }], "youtube")).toEqual([
      "What's Chris's take on AI agents?",
      "What should I watch first?",
      "Where do they contradict themselves?",
    ]);
  });

  it("drops the idea question with no ideas", () => {
    expect(chatSuggestions("Chris", [], null)).toEqual([
      "What should I read first?",
      "Where do they contradict themselves?",
    ]);
  });
});

describe("messageSources", () => {
  it("numbers sources by their place in sourceIds and skips unknown ids", () => {
    const items = indexItems({}, [item("a"), item("c")]);
    expect(messageSources({ sourceIds: ["a", "b", "c"] }, items)).toEqual([
      { n: 1, item: items.a },
      { n: 3, item: items.c },
    ]);
  });

  it("indexItems keeps old items and takes new ones", () => {
    const first = indexItems({}, [item("a")]);
    const next = indexItems(first, [item("b")]);
    expect(Object.keys(next).sort()).toEqual(["a", "b"]);
    expect(first).not.toHaveProperty("b");
  });
});
