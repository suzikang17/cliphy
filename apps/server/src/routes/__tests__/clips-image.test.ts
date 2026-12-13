import { describe, it, expect, vi, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { Hono } from "hono";

function mockChain(result: Record<string, unknown> = {}) {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "insert", "update", "eq", "is", "maybeSingle", "single"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  (chain as { then: unknown }).then = (r: (x: unknown) => void) => r(result);
  return chain;
}
let supabaseMock: { from: ReturnType<typeof vi.fn> };
vi.mock("../../lib/supabase.js", () => ({
  supabase: new Proxy(
    {},
    {
      get: (_, p) =>
        p === "from"
          ? (...a: unknown[]) => (supabaseMock.from as (...x: unknown[]) => unknown)(...a)
          : undefined,
    },
  ),
}));
vi.mock("../../lib/jobs.js", () => ({ jobs: { send: vi.fn() } }));
vi.mock("../../middleware/auth.js", () => ({
  authMiddleware: vi.fn(
    async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => {
      c.set("userId", "u1");
      await next();
    },
  ),
}));
vi.mock("../../services/detectSourceType.js", () => ({ detectSourceType: vi.fn() }));
vi.mock("../../services/extractors/web.js", () => ({ extractWebClip: vi.fn() }));
vi.mock("../../services/extractors/tweet.js", () => ({ extractTweetClip: vi.fn() }));
vi.mock("../../lib/storage.js", () => ({
  signImageUrl: vi.fn(async () => "https://signed.example/a.jpg"),
}));
vi.mock("../../services/processImage.js", () => ({
  runImageVision: vi.fn(async () => ({
    kind: "text",
    content: "ocr'd text",
    excerpt: "ocr'd text",
    metadata: { kind: "text", storagePath: "u1/a.jpg" },
  })),
}));
const capture = vi.hoisted(() => ({
  saveImageBytes: vi.fn(),
  downloadPublicImage: vi.fn(),
  listPublicPageImages: vi.fn(),
}));
vi.mock("../../services/imageCapture.js", async (orig) => ({
  ...(await orig<typeof import("../../services/imageCapture.js")>()),
  ...capture,
}));
vi.mock("../../services/enrich.js", () => ({
  enrichClip: vi.fn(async () => ({ summary: "s", tags: ["t"], category: "idea" })),
}));

const { clipsRoutes } = await import("../clips.js");

describe("POST /clips image branch", () => {
  beforeEach(() => {
    layer("unit");
    epic("Ingest");
    feature("Clips API");
    vi.clearAllMocks();
  });

  it("runs vision synchronously and saves an enriched image clip", async () => {
    supabaseMock = {
      from: vi
        .fn()
        .mockReturnValueOnce(mockChain({ data: [] })) // existing-tags query
        .mockReturnValueOnce(
          mockChain({
            data: {
              id: "c1",
              source_type: "image",
              hero_image_url: "u1/a.jpg",
              content: "ocr'd text",
              category: "idea",
              status: "completed",
              tags: ["t"],
              created_at: "t",
              updated_at: "t",
            },
            error: null,
          }),
        ), // insert
    };
    const app = new Hono();
    app.route("/clips", clipsRoutes);
    const res = await app.request("/clips", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imagePath: "u1/a.jpg" }),
    });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.clip.sourceType).toBe("image");
    expect(json.clip.heroImageUrl).toBe("https://signed.example/a.jpg");
    expect(json.clip.category).toBe("idea");
  });

  it("refuses an image path in someone else's folder", async () => {
    supabaseMock = { from: vi.fn() };
    const app = new Hono();
    app.route("/clips", clipsRoutes);
    const res = await app.request("/clips", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imagePath: "someone-else/a.jpg" }),
    });
    expect(res.status).toBe(403);
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });
});

describe("image capture routes", () => {
  const app = new Hono();
  app.route("/clips", clipsRoutes);
  const savedRow = {
    id: "c2",
    source_type: "image",
    hero_image_url: "u1/x.webp",
    status: "completed",
    tags: [],
    created_at: "t",
    updated_at: "t",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    capture.saveImageBytes.mockResolvedValue({ row: savedRow, path: "u1/x.webp" });
  });

  it("saves uploaded image bytes as a clip", async () => {
    const res = await app.request("/clips/image?pageUrl=https://www.behance.net/gallery/1", {
      method: "POST",
      headers: { "content-type": "image/webp" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(res.status).toBe(201);
    expect((await res.json()).clip.heroImageUrl).toBe("https://signed.example/a.jpg");
    expect(capture.saveImageBytes).toHaveBeenCalledWith(
      "u1",
      expect.any(Uint8Array),
      "image/webp",
      {
        pageUrl: "https://www.behance.net/gallery/1",
      },
    );
  });

  it("refuses an upload that isn't JPEG, PNG or WebP", async () => {
    const res = await app.request("/clips/image", {
      method: "POST",
      headers: { "content-type": "image/gif" },
      body: new Uint8Array([1]),
    });
    expect(res.status).toBe(415);
    expect(capture.saveImageBytes).not.toHaveBeenCalled();
  });

  it("refuses an upload over 4 MB", async () => {
    const res = await app.request("/clips/image", {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(4 * 1024 * 1024 + 1),
    });
    expect(res.status).toBe(413);
  });

  it("fetches an image by address and keeps where it came from", async () => {
    capture.downloadPublicImage.mockResolvedValue({
      bytes: new Uint8Array([1]),
      mediaType: "image/jpeg",
      url: "https://cdn.example.com/a.jpg",
    });
    const res = await app.request("/clips/image-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://cdn.example.com/a.jpg",
        pageUrl: "https://example.com/post",
      }),
    });
    expect(res.status).toBe(201);
    expect(capture.saveImageBytes).toHaveBeenCalledWith(
      "u1",
      expect.any(Uint8Array),
      "image/jpeg",
      {
        pageUrl: "https://example.com/post",
        imageUrl: "https://cdn.example.com/a.jpg",
      },
    );
  });

  it("passes on why an address couldn't be saved", async () => {
    const { ImageCaptureError } = await import("../../services/imageCapture.js");
    capture.downloadPublicImage.mockRejectedValue(
      new ImageCaptureError("Not a supported image (JPEG, PNG or WebP)", 415),
    );
    const res = await app.request("/clips/image-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/post" }),
    });
    expect(res.status).toBe(415);
    expect((await res.json()).error).toBe("Not a supported image (JPEG, PNG or WebP)");
  });

  it("lists a page's images", async () => {
    capture.listPublicPageImages.mockResolvedValue({
      url: "https://example.com/post",
      images: ["https://cdn.example.com/a.jpg"],
    });
    const res = await app.request("/clips/page-images", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/post" }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).images).toEqual(["https://cdn.example.com/a.jpg"]);
  });
});
