// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { epic, feature, layer } from "allure-js-commons";
import "@testing-library/jest-dom/vitest";
import { browserMock } from "../../test/browser-mock";

const quickSaveClip = vi.fn();
vi.mock("../../lib/api", () => ({
  quickSaveClip: (...a: unknown[]) => quickSaveClip(...a),
  saveImageFile: vi.fn(),
  saveImageUrl: vi.fn(),
  saveLink: vi.fn(),
}));
vi.mock("../../lib/tabs/tabMeta", () => ({ getTabMeta: vi.fn().mockResolvedValue({}) }));

import { PageCard, cardPage } from "../PageCard";

describe("PageCard", () => {
  beforeEach(() => {
    layer("unit");
    epic("Capture");
    feature("Save a page from the panel");
    quickSaveClip.mockReset();
  });
  afterEach(cleanup);

  it("is for web pages, not YouTube (the video card) or browser pages", () => {
    expect(cardPage("https://www.behance.net/gallery/1/x")).toBe(true);
    expect(cardPage("https://www.youtube.com/watch?v=abc123")).toBe(false);
    expect(cardPage("https://www.youtube.com/")).toBe(false);
    expect(cardPage("chrome://newtab/")).toBe(false);
    expect(cardPage(undefined)).toBe(false);
  });

  it("Save to Cliphy saves the page with what was read from it", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 3, url: "https://www.behance.net/gallery/1/x", title: "Play Music" },
    ]);
    browserMock.scripting.executeScript.mockResolvedValue([
      { result: { title: "Play Music", description: "A gallery", text: "", scrolledToEnd: true } },
    ]);
    quickSaveClip.mockResolvedValue({
      tags: [],
      suggestedTags: [],
      duplicate: false,
      video: false,
    });
    render(<PageCard />);
    fireEvent.click(await screen.findByText("Save to Cliphy"));
    await screen.findByText("Saved ✓");
    expect(quickSaveClip).toHaveBeenCalledWith({
      url: "https://www.behance.net/gallery/1/x",
      title: "Play Music",
      description: "A gallery",
    });
  });

  it("shows the server's message when the save fails", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 3, url: "https://example.com/a", title: "A" }]);
    quickSaveClip.mockRejectedValue(new Error("Too many saves this hour"));
    render(<PageCard />);
    fireEvent.click(await screen.findByText("Save to Cliphy"));
    await waitFor(() => expect(screen.getByText("Too many saves this hour")).toBeInTheDocument());
  });
});
