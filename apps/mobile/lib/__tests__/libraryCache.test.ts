import { describe, it, expect, beforeEach, vi } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { Summary } from "@cliphy/shared";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => void store.set(k, v),
    removeItem: async (k: string) => void store.delete(k),
  },
}));

const { readLibraryCache, writeLibraryCache, clearLibraryCache } = await import("../libraryCache");

const clip = (id: string, more: Partial<Summary> = {}) =>
  ({ id, sourceType: "web", status: "completed", ...more }) as Summary;

describe("library cache", () => {
  beforeEach(() => {
    layer("unit");
    epic("Mobile");
    feature("Library");
    store.clear();
  });

  it("gives back the last list, per account", async () => {
    await writeLibraryCache("u1", [clip("a"), clip("b")], 1000);
    expect((await readLibraryCache("u1", 2000))?.map((c) => c.id)).toEqual(["a", "b"]);
    expect(await readLibraryCache("u2", 2000)).toBeNull();
  });

  it("keeps at most 200 clips", async () => {
    await writeLibraryCache(
      "u1",
      Array.from({ length: 250 }, (_, i) => clip(String(i))),
      0,
    );
    expect(await readLibraryCache("u1", 0)).toHaveLength(200);
  });

  it("drops image links once they would have expired, keeping the clips", async () => {
    await writeLibraryCache(
      "u1",
      [clip("img", { sourceType: "image", heroImageUrl: "https://signed" })],
      0,
    );
    expect((await readLibraryCache("u1", 10 * 60_000))?.[0].heroImageUrl).toBe("https://signed");
    const old = await readLibraryCache("u1", 2 * 60 * 60_000);
    expect(old?.[0].id).toBe("img");
    expect(old?.[0].heroImageUrl).toBeUndefined();
  });

  it("ignores a broken copy and can be cleared", async () => {
    store.set("library:cache:v1:u1", "{not json");
    expect(await readLibraryCache("u1")).toBeNull();
    await writeLibraryCache("u1", [clip("a")]);
    await clearLibraryCache("u1");
    expect(await readLibraryCache("u1")).toBeNull();
  });
});
