import { describe, it, expect, beforeEach, vi } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import "../../../test/browser-mock";
import { browserMock } from "../../../test/browser-mock";
import { registerDupeInterceptor, undoIntercept } from "../interceptDupes";

type Listener = (...args: unknown[]) => unknown;
const lastListener = (l: { addListener: { mock: { calls: unknown[][] } } }) =>
  l.addListener.mock.calls.at(-1)?.[0] as Listener;

const existing = {
  id: 1,
  windowId: 2,
  url: "https://linear.app/i/ENG-1",
  title: "ENG-1",
  active: false,
  lastAccessed: 500,
};
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("registerDupeInterceptor", () => {
  let onCreated: Listener;
  let onUpdated: Listener;

  beforeEach(() => {
    layer("unit");
    epic("Extension");
    feature("Tabs View — duplicates");
    vi.clearAllMocks();
    browserMock.storage.local.get.mockResolvedValue({}); // enabled by default
    // The browser session started long ago (not restoring tabs right now).
    browserMock.storage.session.get.mockResolvedValue({ "tabs:dedupe:sessionStart": 1 });
    // Chrome's storage/tabs APIs return promises; the shared mock's bare vi.fn()s don't.
    browserMock.storage.session.set.mockResolvedValue(undefined);
    browserMock.storage.session.remove.mockResolvedValue(undefined);
    browserMock.tabs.remove.mockResolvedValue(undefined);
    browserMock.tabs.create.mockResolvedValue({ id: 99 });
    browserMock.tabs.get.mockImplementation(async (id: number) => ({ ...existing, id }));
    browserMock.windows.get.mockResolvedValue({ id: 2, focused: true });
    registerDupeInterceptor();
    onCreated = lastListener(browserMock.tabs.onCreated);
    onUpdated = lastListener(browserMock.tabs.onUpdated);
  });

  it("closes a new foreground duplicate and switches to the existing tab", async () => {
    const fresh = { id: 9, windowId: 1, url: existing.url, title: "ENG-1", active: true };
    browserMock.tabs.query.mockResolvedValue([existing, fresh]);

    onCreated({ id: 9, pendingUrl: existing.url });
    onUpdated(9, { url: fresh.url, status: "complete" }, fresh);
    await new Promise((r) => setTimeout(r, 180));

    expect(browserMock.tabs.update).toHaveBeenCalledWith(1, { active: true });
    expect(browserMock.windows.update).toHaveBeenCalledWith(2, { focused: true });
    expect(browserMock.tabs.remove).toHaveBeenCalledWith(9);
    expect(browserMock.storage.session.set).toHaveBeenCalledWith({
      "tabs:dedupe:last": expect.objectContaining({ url: fresh.url }),
    });
  });

  it("waits for redirects to finish before comparing pages", async () => {
    const fresh = { id: 19, windowId: 1, url: existing.url, active: true };
    browserMock.tabs.query.mockResolvedValue([existing, fresh]);
    onCreated({ id: 19, pendingUrl: existing.url });
    onUpdated(19, { url: fresh.url, status: "loading" }, fresh);
    await flush();
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
    onUpdated(19, { status: "complete" }, { ...fresh, url: existing.url + "?version=2" });
    await flush();
    await flush();
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("leaves tabs alone while the browser is restoring its session", async () => {
    browserMock.storage.session.get.mockResolvedValue({}); // fresh browser session
    registerDupeInterceptor();
    onCreated = lastListener(browserMock.tabs.onCreated);
    onUpdated = lastListener(browserMock.tabs.onUpdated);
    const restored = { id: 9, windowId: 1, url: existing.url, title: "ENG-1", active: false };
    browserMock.tabs.query.mockResolvedValue([existing, restored]);

    onCreated({ id: 9, pendingUrl: existing.url });
    onUpdated(9, { url: restored.url, status: "complete" }, restored);
    await flush();
    await flush();

    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("never intercepts navigation of a tab that wasn't just created", async () => {
    const navigated = { id: 5, windowId: 1, url: existing.url, title: "ENG-1", active: true };
    browserMock.tabs.query.mockResolvedValue([existing, navigated]);

    onUpdated(5, { url: navigated.url, status: "complete" }, navigated);
    await flush();
    await flush();

    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("respects the off toggle", async () => {
    browserMock.storage.local.get.mockResolvedValue({ "tabs:dedupe:enabled": false });
    const fresh = { id: 9, windowId: 1, url: existing.url, title: "ENG-1", active: true };
    browserMock.tabs.query.mockResolvedValue([existing, fresh]);

    onCreated({ id: 9, pendingUrl: existing.url });
    onUpdated(9, { url: fresh.url, status: "complete" }, fresh);
    await flush();
    await flush();

    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("leaves alone an address typed into a blank new tab", async () => {
    const typed = { id: 9, windowId: 1, url: existing.url, title: "ENG-1", active: true };
    browserMock.tabs.query.mockResolvedValue([existing, typed]);

    onCreated({ id: 9, url: "chrome://newtab/", pendingUrl: "chrome://newtab/" });
    onUpdated(9, { url: typed.url, status: "complete" }, typed);
    await new Promise((r) => setTimeout(r, 180));

    expect(browserMock.tabs.update).not.toHaveBeenCalled();
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("doesn't switch you away when the new tab has already moved on", async () => {
    const fresh = { id: 9, windowId: 1, url: existing.url, title: "ENG-1", active: true };
    browserMock.tabs.query.mockResolvedValue([existing, fresh]);
    browserMock.tabs.get.mockImplementation(async (id: number) =>
      id === 9 ? { ...fresh, url: "https://linear.app/i/ENG-2" } : existing,
    );

    onCreated({ id: 9, pendingUrl: existing.url });
    onUpdated(9, { url: fresh.url, status: "complete" }, fresh);
    await new Promise((r) => setTimeout(r, 180));

    expect(browserMock.tabs.update).not.toHaveBeenCalled();
    expect(browserMock.windows.update).not.toHaveBeenCalled();
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("keeps both tabs when the other window won't come forward", async () => {
    browserMock.windows.get.mockResolvedValue({ id: 2, focused: false });
    const fresh = { id: 9, windowId: 1, url: existing.url, title: "ENG-1", active: true };
    browserMock.tabs.query.mockResolvedValue([existing, fresh]);

    onCreated({ id: 9, pendingUrl: existing.url });
    onUpdated(9, { url: fresh.url, status: "complete" }, fresh);
    await new Promise((r) => setTimeout(r, 180));

    expect(browserMock.tabs.move).not.toHaveBeenCalled();
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
  });

  it("undo reopens the page and lets it through for a moment", async () => {
    await undoIntercept(existing.url);
    expect(browserMock.storage.session.set).toHaveBeenCalledWith({
      "tabs:dedupe:bypass": [expect.objectContaining({ url: "https://linear.app/i/ENG-1" })],
    });
    expect(browserMock.tabs.create).toHaveBeenCalledWith({ url: existing.url });
  });
});
