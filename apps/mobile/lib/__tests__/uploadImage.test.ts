import { describe, it, expect, beforeEach, vi } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

vi.mock("expo-image-manipulator", () => ({
  manipulateAsync: vi.fn(),
  SaveFormat: { JPEG: "jpeg" },
}));
vi.mock("../supabase", () => ({ supabase: {} }));
const api = vi.hoisted(() => ({ addClip: vi.fn(), apiFetch: vi.fn() }));
vi.mock("../api", () => api);
const desktop = vi.hoisted(() => ({ DESKTOP: false }));
vi.mock("../desktop", () => desktop);

const { storagePathFor, uploadPreparedImage } = await import("../uploadImage");

describe("storagePathFor", () => {
  beforeEach(() => {
    layer("unit");
    epic("Capture");
    feature("Upload");
  });

  it("namespaces the path under the user id and keeps a jpg extension", () => {
    const p = storagePathFor("user-123");
    expect(p.startsWith("user-123/")).toBe(true);
    expect(p.endsWith(".jpg")).toBe(true);
  });
});

describe("uploadPreparedImage on desktop", () => {
  it("sends the image itself to the API, with no storage sign-in", async () => {
    desktop.DESKTOP = true;
    const blob = new Blob(["jpg"], { type: "image/jpeg" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ blob: async () => blob })),
    );
    api.apiFetch.mockResolvedValue({ clip: { id: "c1" } });

    const clip = await uploadPreparedImage("blob:prepared");

    expect(clip).toEqual({ id: "c1" });
    expect(api.apiFetch).toHaveBeenCalledWith("/api/clips/image", {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: blob,
    });
    expect(api.addClip).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    desktop.DESKTOP = false;
  });
});
