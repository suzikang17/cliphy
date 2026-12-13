// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { epic, feature, layer } from "allure-js-commons";
import {
  collectPageImages,
  mainImages,
  readDrop,
  saveAddress,
  saveAll,
  type SaveImageDeps,
} from "../images";

function drop(data: Record<string, string>, files: File[] = []) {
  return { files: files as unknown as FileList, getData: (t: string) => data[t] ?? "" };
}
const httpError = (status: number, message: string) =>
  Object.assign(new Error(message), { status });

function makeDeps(over: Partial<SaveImageDeps> = {}): SaveImageDeps {
  return {
    saveImageFile: vi.fn().mockResolvedValue({}),
    saveImageUrl: vi.fn().mockResolvedValue({}),
    saveLink: vi.fn().mockResolvedValue({}),
    fetchImage: vi.fn().mockResolvedValue(new Blob(["x"], { type: "image/png" })),
    prepare: async (b) => b,
    ...over,
  };
}

describe("image saving", () => {
  beforeEach(() => {
    layer("unit");
    epic("Extension");
    feature("Image capture");
  });

  describe("readDrop", () => {
    it("takes image files and ignores other files", () => {
      const png = new File(["a"], "a.png", { type: "image/png" });
      const pdf = new File(["b"], "b.pdf", { type: "application/pdf" });
      expect(readDrop(drop({}, [png, pdf]))).toEqual({ files: [png], urls: [] });
    });

    it("an image dragged from a page is its image, not the link around it", () => {
      const r = readDrop(
        drop({
          "text/html": '<a href="https://site.com/post"><img src="https://cdn.site.com/a.jpg"></a>',
          "text/uri-list": "https://site.com/post",
        }),
      );
      expect(r.urls).toEqual(["https://cdn.site.com/a.jpg"]);
    });

    it("a dragged link is its address", () => {
      expect(readDrop(drop({ "text/uri-list": "# comment\r\nhttps://a.com/x" })).urls).toEqual([
        "https://a.com/x",
      ]);
      expect(readDrop(drop({ "text/plain": "https://b.com/y" })).urls).toEqual(["https://b.com/y"]);
      expect(readDrop(drop({ "text/plain": "just words" })).urls).toEqual([]);
    });
  });

  describe("saveAddress", () => {
    it("saves an image address as an image", async () => {
      const deps = makeDeps();
      expect(await saveAddress("https://cdn/a.jpg", deps, { pageUrl: "https://p" })).toBe("image");
      expect(deps.saveImageUrl).toHaveBeenCalledWith("https://cdn/a.jpg", "https://p");
    });

    it("saves a page address as a link", async () => {
      const deps = makeDeps({
        saveImageUrl: vi.fn().mockRejectedValue(httpError(415, "Not an image")),
      });
      expect(await saveAddress("https://site.com/post", deps)).toBe("link");
      expect(deps.saveLink).toHaveBeenCalledWith("https://site.com/post");
    });

    it("never saves links when saving a page's images", async () => {
      const deps = makeDeps({
        saveImageUrl: vi.fn().mockRejectedValue(httpError(415, "Not an image")),
      });
      await expect(saveAddress("https://x", deps, { imagesOnly: true })).rejects.toThrow(
        "Not an image",
      );
      expect(deps.saveLink).not.toHaveBeenCalled();
    });

    it("uploads from the browser when the server couldn't fetch the image", async () => {
      const deps = makeDeps({
        saveImageUrl: vi.fn().mockRejectedValue(httpError(502, "Failed to fetch image (403)")),
      });
      expect(await saveAddress("https://cdn/a.jpg", deps, { pageUrl: "https://p" })).toBe("image");
      expect(deps.fetchImage).toHaveBeenCalledWith("https://cdn/a.jpg");
      expect(deps.saveImageFile).toHaveBeenCalledWith(expect.any(Blob), "https://p");
    });

    it("keeps the server's message when the browser can't fetch it either", async () => {
      const deps = makeDeps({
        saveImageUrl: vi.fn().mockRejectedValue(httpError(502, "Failed to fetch image (403)")),
        fetchImage: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      await expect(saveAddress("https://cdn/a.jpg", deps)).rejects.toThrow(
        "Failed to fetch image (403)",
      );
    });

    it("doesn't retry from the browser when signed out", async () => {
      const deps = makeDeps({
        saveImageUrl: vi.fn().mockRejectedValue(httpError(401, "Unauthorized")),
      });
      await expect(saveAddress("https://cdn/a.jpg", deps)).rejects.toThrow("Unauthorized");
      expect(deps.fetchImage).not.toHaveBeenCalled();
    });
  });

  it("saveAll counts images, links and each failure's message", async () => {
    const saveImageUrl = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(httpError(415, "Not an image"))
      .mockRejectedValueOnce(httpError(429, "Too many images this hour"));
    const deps = makeDeps({ saveImageUrl });
    const progress: number[] = [];
    const file = new File(["a"], "a.png", { type: "image/png" });
    const r = await saveAll(
      { files: [file], urls: ["https://a", "https://b", "https://c"] },
      deps,
      { onProgress: (n) => progress.push(n) },
    );
    expect(r).toEqual({ images: 2, links: 1, errors: ["Too many images this hour"] });
    expect(progress.at(-1)).toBe(4);
  });

  it("saving a page's images saves the page as a link too", async () => {
    const savePage = vi.fn().mockResolvedValue({});
    const saveLink = vi.fn();
    const deps = makeDeps({ savePage, saveLink });
    const page = { url: "https://www.behance.net/gallery/1/x", title: "Play Music", text: "..." };
    const r = await saveAll({ files: [], urls: ["https://img/a.jpg", "https://img/b.jpg"] }, deps, {
      pageUrl: page.url,
      imagesOnly: true,
      page,
    });
    expect(savePage).toHaveBeenCalledWith(page);
    expect(saveLink).not.toHaveBeenCalled();
    expect(r).toEqual({ images: 2, links: 1, errors: [] });
  });

  it("collectPageImages lists each loaded content image once, largest size", async () => {
    document.body.innerHTML = `
      <img id="logo" src="https://site.com/logo.png">
      <picture><source srcset="https://cdn/a-1400.jpg 1400w, https://cdn/a-3840.jpg 3840w"><img id="a" src="https://cdn/a-1400.jpg"></picture>
      <img id="b" src="https://cdn/b.jpg">
      <img id="small" src="https://cdn/thumb.jpg">
      <img id="dup" src="https://cdn/b.jpg">`;
    const size = (id: string, w: number, h: number) => {
      const el = document.getElementById(id)!;
      Object.defineProperty(el, "naturalWidth", { value: w });
      Object.defineProperty(el, "naturalHeight", { value: h });
      el.getBoundingClientRect = () => ({ width: w / 2 }) as DOMRect;
    };
    size("logo", 400, 400);
    size("a", 1400, 1800);
    size("b", 800, 600);
    size("small", 120, 90);
    size("dup", 800, 600);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    vi.useFakeTimers();
    const found = collectPageImages();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect((await found).map((i) => [i.url, i.shownWidth])).toEqual([
      ["https://cdn/a-3840.jpg", 700],
      ["https://cdn/b.jpg", 400],
    ]);
  });

  it("ticks the images the page shows large, not thumbnails and banners beside them", () => {
    const img = (url: string, shownWidth: number) => ({ url, preview: url, shownWidth });
    const picked = mainImages([
      img("gallery-1", 990),
      img("gallery-2", 990),
      img("more-by-creator", 286),
      img("pro-banner", 544),
    ]);
    expect([...picked]).toEqual(["gallery-1", "gallery-2"]);
  });
});
