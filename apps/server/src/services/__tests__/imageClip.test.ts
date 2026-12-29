import { describe, it, expect, vi, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { makeDb, type FakeDb } from "../../test/fakeSupabase.js";

let db: FakeDb;
vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
const runImageVision = vi.fn();
vi.mock("../processImage.js", () => ({
  runImageVision: (...a: unknown[]) => runImageVision(...a),
}));
const enrichClip = vi.fn();
vi.mock("../enrich.js", () => ({ enrichClip: (...a: unknown[]) => enrichClip(...a) }));

const { createImageClip } = await import("../imageClip.js");

describe("createImageClip", () => {
  beforeEach(() => {
    layer("unit");
    epic("Ingest");
    feature("Image clip");
    runImageVision.mockReset();
    enrichClip.mockReset();
    db = makeDb((op) => {
      if (op.table === "clips" && op.action === "insert") {
        return { data: { id: "c1", ...(op.payload as object) } };
      }
      if (op.table === "clips") return { data: [{ tags: ["idea"] }] };
      return undefined;
    });
    runImageVision.mockResolvedValue({
      kind: "text",
      content: "hello",
      excerpt: "hello",
      metadata: { storagePath: "u1/a.png" },
    });
    enrichClip.mockResolvedValue({ summary: "s", tags: ["typography"], category: "idea" });
  });

  it("tags the created clip from what it shows", async () => {
    const row = await createImageClip("u1", "u1/a.png");
    expect(row.tags).toEqual(["typography"]);
    expect(row).toMatchObject({ id: "c1", source_type: "image", status: "completed" });
  });

  it("marks the clip failed when vision fails", async () => {
    runImageVision.mockRejectedValue(new Error("unsupported image"));
    const row = await createImageClip("u1", "u1/a.heic");
    expect(row).toMatchObject({
      status: "failed",
      error_message: "unsupported image",
      tags: [],
    });
  });

  it("throws when the clip cannot be saved", async () => {
    db = makeDb((op) =>
      op.action === "insert" ? { data: null, error: { message: "x" } } : { data: [] },
    );
    await expect(createImageClip("u1", "u1/a.png")).rejects.toThrow(/save clip/i);
  });
});
