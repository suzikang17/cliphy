import { describe, expect, it } from "vitest";
import type { AppState } from "../controller.js";
import { statusLine } from "../status.js";

const state = (over: Partial<AppState>): AppState => ({
  step: "ready",
  code: null,
  needsNewCode: false,
  error: null,
  account: null,
  offline: false,
  lastSave: null,
  ...over,
});

describe("menu-bar status line", () => {
  it("says whether the Mac is connected", () => {
    expect(statusLine(state({ step: "checking" }))).toBe("Connecting…");
    expect(statusLine(state({ step: "pair" }))).toBe("Not connected");
    expect(statusLine(state({}))).toBe("Connected");
    expect(statusLine(state({ offline: true }))).toBe("No connection");
  });

  it("shows how the last save went", () => {
    expect(statusLine(state({ lastSave: "Saved" }))).toBe("Saved");
    expect(statusLine(state({ lastSave: "Monthly limit reached", offline: true }))).toBe(
      "Monthly limit reached",
    );
  });

  it("does not show an old save once the Mac is no longer connected", () => {
    expect(statusLine(state({ step: "pair", lastSave: "Saved" }))).toBe("Not connected");
  });
});
