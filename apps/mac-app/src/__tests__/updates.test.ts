import { describe, expect, it, vi } from "vitest";
import { startUpdates, type UpdaterLike } from "../updates.js";

function fakeUpdater() {
  const handlers: Record<string, (arg: never) => void> = {};
  const u = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    on: vi.fn((event: string, fn: (arg: never) => void) => {
      handlers[event] = fn;
    }),
    checkForUpdates: vi.fn().mockResolvedValue(undefined),
    quitAndInstall: vi.fn(),
  };
  return { u: u as unknown as UpdaterLike & typeof u, handlers };
}

describe("startUpdates", () => {
  it("checks at once and on a timer, downloading in the background", () => {
    const { u } = fakeUpdater();
    let tick: () => void = () => {};
    startUpdates(u, { onReady: vi.fn(), log: vi.fn(), setInterval: (fn) => (tick = fn) });
    expect(u.autoDownload).toBe(true);
    expect(u.autoInstallOnAppQuit).toBe(true);
    expect(u.checkForUpdates).toHaveBeenCalledTimes(1);
    tick();
    expect(u.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it("offers the downloaded version, then stops checking", () => {
    const { u, handlers } = fakeUpdater();
    const onReady = vi.fn();
    let tick: () => void = () => {};
    const updates = startUpdates(u, { onReady, log: vi.fn(), setInterval: (fn) => (tick = fn) });
    updates.install();
    expect(u.quitAndInstall).not.toHaveBeenCalled();
    handlers["update-downloaded"]({ version: "0.3.12" } as never);
    expect(onReady).toHaveBeenCalledWith("0.3.12");
    tick();
    expect(u.checkForUpdates).toHaveBeenCalledTimes(1);
    updates.install();
    expect(u.quitAndInstall).toHaveBeenCalled();
  });

  it("logs a failed check instead of throwing", async () => {
    const { u } = fakeUpdater();
    u.checkForUpdates.mockRejectedValue(new Error("offline"));
    const log = vi.fn();
    startUpdates(u, { onReady: vi.fn(), log, setInterval: () => 0 });
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toHaveBeenCalledWith("Update check failed: offline");
  });
});
