import { describe, it, expect, vi, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("../../modules/cliphy-share-store", () => ({ shareStore: { available: false } }));
vi.mock("../api", () => ({ apiFetch: vi.fn() }));

const { setUpShareSheet, forgetShareSheet, takeQueuedShares } = await import("../shareSheet");
type Deps = Parameters<typeof setUpShareSheet>[2] & object;

function makeDeps(over: { hasKey?: boolean; owner?: string | null; available?: boolean } = {}) {
  const kv = new Map<string, string>();
  if (over.owner) kv.set("shareSheet:owner", over.owner);
  const store = {
    available: over.available ?? true,
    configure: vi.fn(),
    setCoachOn: vi.fn(),
    hasKey: vi.fn(() => over.hasKey ?? false),
    takeQueued: vi.fn(() => [{ kind: "link" as const, url: "https://a.test" }]),
  };
  const deps: Deps = {
    store,
    createKey: vi.fn(async () => ({ key: "cliphy_sk_share", id: "key-1" })),
    revokeKey: vi.fn(async () => ({})),
    get: async (k) => kv.get(k) ?? null,
    set: async (k, v) => void kv.set(k, v),
    remove: async (k) => void kv.delete(k),
    apiUrl: "https://api.cliphy.app",
  };
  return { deps, store, kv };
}

describe("share sheet setup", () => {
  beforeEach(() => {
    layer("unit");
    epic("Mobile");
    feature("Share sheet");
  });

  it("makes a share key once and hands it to the extension", async () => {
    const { deps, store, kv } = makeDeps();
    await setUpShareSheet("u1", false, deps);
    expect(deps.createKey).toHaveBeenCalledTimes(1);
    expect(store.configure).toHaveBeenCalledWith(
      "cliphy_sk_share",
      "https://api.cliphy.app",
      false,
    );
    expect(kv.get("shareSheet:owner")).toBe("u1");
    expect(kv.get("shareSheet:keyId")).toBe("key-1");
  });

  it("keeps the key it has for the same account, updating only the coach", async () => {
    const { deps, store } = makeDeps({ hasKey: true, owner: "u1" });
    await setUpShareSheet("u1", true, deps);
    expect(deps.createKey).not.toHaveBeenCalled();
    expect(store.setCoachOn).toHaveBeenCalledWith(true);
  });

  it("makes a new key when another account signs in", async () => {
    const { deps } = makeDeps({ hasKey: true, owner: "someone-else" });
    await setUpShareSheet("u1", false, deps);
    expect(deps.createKey).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the extension (Android, web)", async () => {
    const { deps, store } = makeDeps({ available: false });
    await setUpShareSheet("u1", false, deps);
    expect(deps.createKey).not.toHaveBeenCalled();
    expect(store.configure).not.toHaveBeenCalled();
    expect(takeQueuedShares(deps)).toEqual([]);
  });

  it("on sign-out the extension forgets the key and it is revoked", async () => {
    const { deps, store, kv } = makeDeps();
    await setUpShareSheet("u1", false, deps);
    await forgetShareSheet(deps);
    expect(store.configure).toHaveBeenLastCalledWith(null, "https://api.cliphy.app", false);
    expect(deps.revokeKey).toHaveBeenCalledWith("key-1");
    expect(kv.size).toBe(0);
  });

  it("hands over what the extension queued", () => {
    const { deps } = makeDeps();
    expect(takeQueuedShares(deps)).toEqual([{ kind: "link", url: "https://a.test" }]);
  });
});
