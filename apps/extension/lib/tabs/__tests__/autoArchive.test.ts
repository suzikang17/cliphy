import { beforeEach, describe, expect, it, vi } from "vitest";
import "../../../test/browser-mock";
import { browserMock as b } from "../../../test/browser-mock";
vi.mock("../../api", () => ({
  organizeTabs: vi.fn().mockRejectedValue(new Error("offline")),
  summarizeTabContext: vi.fn().mockRejectedValue(new Error("offline")),
}));
import {
  ARCHIVE_PREFIX,
  ARCHIVE_SETTINGS,
  eligibleForArchive,
  runAutoArchive,
  restoreArchive,
} from "../autoArchive";
const now = Date.now();
const old = {
  id: 1,
  windowId: 1,
  url: "https://example.org/project",
  title: "Project notes",
  active: false,
  lastAccessed: now - 10 * 86400000,
  discarded: false,
  index: 0,
  highlighted: false,
  incognito: false,
  pinned: false,
};
let data: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  data = { [ARCHIVE_SETTINGS]: { enabled: true, days: 7 } };
  b.storage.local.get.mockImplementation(async () => data);
  b.storage.local.set.mockImplementation(async (values) => {
    data = { ...data, ...structuredClone(values) };
  });
  b.storage.session.get.mockResolvedValue({});
  b.tabs.query.mockResolvedValue([old]);
  b.tabs.get.mockResolvedValue(old);
  b.tabs.remove.mockResolvedValue(undefined);
  b.tabs.create.mockResolvedValue({ id: 2 });
});
describe("recoverable automatic cleanup", () => {
  it.each([
    { active: true },
    { pinned: true },
    { audible: true },
    { incognito: true },
    { lastAccessed: 0 },
    { lastAccessed: now },
  ])("protects %o", (change) => {
    expect(eligibleForArchive({ ...old, ...change }, 7, now)).toBe(false);
  });
  it("persists an archive before removing a tab, including dates and URL", async () => {
    b.tabs.remove.mockImplementation(async () => {
      const entry = Object.entries(data).find(([k]) => k.startsWith(ARCHIVE_PREFIX))?.[1] as {
        pages: { url: string; lastAccessed: number }[];
      };
      expect(entry.pages[0]).toMatchObject({ url: old.url, lastAccessed: old.lastAccessed });
    });
    expect(await runAutoArchive()).toBe(1);
    expect(b.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ active: false }));
  });
  it("does not close anything when storage fails", async () => {
    b.storage.local.set.mockRejectedValue(new Error("quota"));
    await expect(runAutoArchive()).rejects.toThrow("quota");
    expect(b.tabs.remove).not.toHaveBeenCalled();
  });
  it("does not close a tab the user revisited during analysis", async () => {
    b.tabs.get.mockResolvedValue({ ...old, active: true });
    expect(await runAutoArchive()).toBe(0);
    expect(b.tabs.remove).not.toHaveBeenCalled();
  });
  it("does not close a tab that navigated during analysis", async () => {
    b.tabs.get.mockResolvedValue({ ...old, url: "https://example.org/edit" });
    expect(await runAutoArchive()).toBe(0);
    expect(b.tabs.remove).not.toHaveBeenCalled();
  });
  it("restores every recorded page without deleting its archive", async () => {
    const entry = {
      id: "saved",
      label: "Research",
      savedAt: now,
      summary: "",
      closedUrls: [old.url],
      pages: [
        { url: old.url, title: old.title, firstRecordedAt: now, lastAccessed: old.lastAccessed },
      ],
    };
    data[ARCHIVE_PREFIX + entry.id] = entry;
    await restoreArchive(entry);
    expect(b.tabs.create).toHaveBeenCalledWith({ url: old.url });
    expect(data[ARCHIVE_PREFIX + entry.id]).toEqual(entry);
  });

  it("is off until enabled", async () => {
    data = {};
    expect(await runAutoArchive()).toBe(0);
    expect(b.tabs.remove).not.toHaveBeenCalled();
  });
});
