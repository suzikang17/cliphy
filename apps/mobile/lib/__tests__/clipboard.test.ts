import { describe, it, expect } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

import { shouldOffer, linkIn, QUIET_AFTER_ANSWER_MS } from "../clipboardOffer";

describe("offering a copied link", () => {
  it("offers only when the clipboard holds a link", () => {
    layer("unit");
    epic("Capture");
    feature("Clipboard");
    expect(shouldOffer({ hasLink: false, answeredAt: null, now: 0 })).toBe(false);
    expect(shouldOffer({ hasLink: true, answeredAt: null, now: 0 })).toBe(true);
  });

  it("stays quiet for a while after you add or skip", () => {
    const answeredAt = 1_000_000;
    expect(shouldOffer({ hasLink: true, answeredAt, now: answeredAt + 60_000 })).toBe(false);
    expect(
      shouldOffer({ hasLink: true, answeredAt, now: answeredAt + QUIET_AFTER_ANSWER_MS }),
    ).toBe(true);
  });

  it("finds the link in pasted text", () => {
    expect(linkIn("https://youtu.be/abc")).toBe("https://youtu.be/abc");
    expect(linkIn("look at this (https://x.com/a/status/1).")).toBe("https://x.com/a/status/1");
    expect(linkIn("no link here")).toBeNull();
  });
});
