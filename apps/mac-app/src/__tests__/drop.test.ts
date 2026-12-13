import { describe, it, expect, vi, beforeEach } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { dropFiles, dropText, readImageFile, type DropDeps } from "../drop.js";

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function makeDeps(
  routes: Record<string, (body: unknown) => Response>,
  over: Partial<DropDeps> = {},
) {
  const calls: { route: string; init: RequestInit }[] = [];
  const deps: DropDeps = {
    apiUrl: "https://api.test/",
    apiKey: () => "cliphy_key",
    fetch: vi.fn(async (url: string, init: RequestInit) => {
      const route = url.replace("https://api.test", "");
      calls.push({ route, init });
      const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
      const handler = routes[route];
      return handler ? handler(body) : reply(404, { error: "Not found" });
    }),
    readImage: vi.fn(async (file: string) =>
      file.endsWith(".png") ? { bytes: Buffer.from("png"), mediaType: "image/png" } : null,
    ),
    choose: vi.fn(async () => null),
    notify: vi.fn(),
    ...over,
  };
  return { deps, calls };
}

describe("menu-bar drops", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uploads dropped image files with the Mac's key and skips other files", async () => {
    const { deps, calls } = makeDeps({ "/api/clips/image": () => reply(201, { clip: {} }) });
    await dropFiles(["/a.png", "/notes.txt"], deps);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.headers).toMatchObject({
      Authorization: "Bearer cliphy_key",
      "Content-Type": "image/png",
    });
    expect(deps.notify).toHaveBeenCalledWith("Saved 1 image to Cliphy");
  });

  it("shows the server's message when a file can't be saved", async () => {
    const { deps } = makeDeps({
      "/api/clips/image": () => reply(429, { error: "Too many images this hour" }),
    });
    await dropFiles(["/a.png"], deps);
    expect(deps.notify).toHaveBeenCalledWith("Error", "Too many images this hour");
  });

  it("says so when the Mac isn't connected", async () => {
    const { deps } = makeDeps({}, { apiKey: () => null });
    await dropText("https://cdn.test/a.jpg", deps);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.notify).toHaveBeenCalledWith("Error", "This Mac is not connected");
  });

  it("saves a dropped image address as an image", async () => {
    const { deps, calls } = makeDeps({ "/api/clips/image-url": () => reply(201, { clip: {} }) });
    await dropText(" https://cdn.test/a.jpg\n", deps);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ url: "https://cdn.test/a.jpg" });
    expect(deps.notify).toHaveBeenCalledWith("Saved 1 image to Cliphy");
  });

  it("ignores dropped text that isn't an address", async () => {
    const { deps } = makeDeps({});
    await dropText("some words", deps);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.notify).not.toHaveBeenCalled();
  });

  it("a dropped page offers its images, and saves them all with the page", async () => {
    const saved: unknown[] = [];
    const { deps } = makeDeps(
      {
        "/api/clips/image-url": (body) => {
          if ((body as { url: string }).url === "https://site.test/gallery")
            return reply(415, { error: "Not a supported image (JPEG, PNG or WebP)" });
          saved.push(body);
          return reply(201, { clip: {} });
        },
        "/api/clips/page-images": () =>
          reply(200, { images: ["https://cdn.test/1.jpg", "https://cdn.test/2.jpg"] }),
      },
      { choose: vi.fn(async () => "images" as const) },
    );
    await dropText("https://site.test/gallery", deps);
    expect(deps.choose).toHaveBeenCalledWith("https://site.test/gallery", 2);
    expect(saved).toEqual([
      { url: "https://cdn.test/1.jpg", pageUrl: "https://site.test/gallery" },
      { url: "https://cdn.test/2.jpg", pageUrl: "https://site.test/gallery" },
    ]);
    expect(deps.notify).toHaveBeenCalledWith("Saved 2 images to Cliphy");
  });

  it("a dropped page can be saved as a link even when the server can't read it", async () => {
    const { deps, calls } = makeDeps(
      {
        "/api/clips/image-url": () => reply(415, { error: "Not an image" }),
        "/api/clips/page-images": () => reply(502, { error: "Failed to fetch page (403)" }),
        "/api/clips": () => reply(201, { clip: {} }),
      },
      { choose: vi.fn(async () => "link" as const) },
    );
    await dropText("https://site.test/post", deps);
    expect(deps.choose).toHaveBeenCalledWith("https://site.test/post", null);
    expect(calls.at(-1)?.route).toBe("/api/clips");
    expect(deps.notify).toHaveBeenCalledWith("Saved link to Cliphy");
  });

  describe("readImageFile", () => {
    it("sends JPEG/PNG/WebP as they are and converts other images", async () => {
      const dir = await mkdtemp(path.join(tmpdir(), "drop-test-"));
      const png = path.join(dir, "a.png");
      const heic = path.join(dir, "b.HEIC");
      await writeFile(png, "png-bytes");
      await writeFile(heic, "heic-bytes");
      const convert = vi.fn(async (_src: string, out: string) => writeFile(out, "jpeg-bytes"));

      expect(await readImageFile(png, convert)).toEqual({
        bytes: Buffer.from("png-bytes"),
        mediaType: "image/png",
      });
      expect(await readImageFile(heic, convert)).toEqual({
        bytes: Buffer.from("jpeg-bytes"),
        mediaType: "image/jpeg",
      });
      expect(await readImageFile(path.join(dir, "notes.txt"), convert)).toBeNull();
      expect(convert).toHaveBeenCalledTimes(1);
    });
  });
});
