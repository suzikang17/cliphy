import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

vi.mock("../../lib/supabase.js", () => ({ supabase: {} }));
vi.mock("../../lib/proxy.js", () => ({ fetchViaProxy: vi.fn() }));
vi.mock("../imageClip.js", () => ({ createImageClip: vi.fn() }));

const { publicHttpUrl, findPageImages, downloadPublicImage, imageTypeOf } =
  await import("../imageCapture.js");

describe("imageCapture", () => {
  beforeEach(() => {
    layer("unit");
    epic("Ingest");
    feature("Image capture");
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("publicHttpUrl", () => {
    it("accepts public http(s) addresses", () => {
      expect(publicHttpUrl("https://mir-s3-cdn-cf.behance.net/a.jpg")?.hostname).toBe(
        "mir-s3-cdn-cf.behance.net",
      );
    });
    it.each([
      "ftp://example.com/a.jpg",
      "file:///etc/passwd",
      "http://localhost:3001/x",
      "http://169.254.169.254/latest/meta-data",
      "http://127.0.0.1/x",
      "http://[::1]/x",
      "http://intranet/x",
      "http://printer.local/x",
      "https://user:pw@example.com/x",
      "not a url",
      42,
    ])("refuses %s", (raw) => {
      expect(publicHttpUrl(raw)).toBeNull();
    });
  });

  it("knows which image types vision reads", () => {
    expect(imageTypeOf("image/webp")).toBe("image/webp");
    expect(imageTypeOf("image/jpeg; charset=binary")).toBe("image/jpeg");
    expect(imageTypeOf("image/gif")).toBeNull();
    expect(imageTypeOf("text/html")).toBeNull();
  });

  describe("findPageImages", () => {
    it("on a gallery page, keeps the large images, largest size each, once", () => {
      const html = `
        <img src="/logo.png" width="40">
        <picture>
          <source srcset="https://cdn.x/project_modules/1400_webp/a.jpg 1400w, https://cdn.x/project_modules/max_3840_webp/a.jpg 3840w">
          <img src="https://cdn.x/project_modules/1400/a.jpg">
        </picture>
        <img srcset="https://cdn.x/b-1200.jpg 1200w, https://cdn.x/b-2400.jpg 2400w" src="https://cdn.x/b-1200.jpg">
        <img src="https://cdn.x/b-1200.jpg">
        <img width="2000" srcset="https://cdn.x/c-2000.jpg 1x, https://cdn.x/c-3840.jpg 1.64x" src="https://cdn.x/c-2000.jpg">
        <img sizes="404px" srcset="https://cdn.x/more-404.jpg 404w, https://cdn.x/more-808.jpg 808w">
        <img srcset="https://static.x/pro-banner-2x.webp 2x" src="https://static.x/pro-banner.webp">
        <img src="https://cdn.x/icons/menu.svg">
        <img src="data:image/png;base64,AAAA">`;
      expect(findPageImages(html, "https://www.behance.net/gallery/1")).toEqual([
        "https://cdn.x/project_modules/max_3840_webp/a.jpg",
        "https://cdn.x/b-2400.jpg",
        "https://cdn.x/c-3840.jpg",
      ]);
    });

    it("on a page without size hints, keeps every content image", () => {
      const html = `
        <img src="https://site.com/a.jpg">
        <img srcset="https://site.com/b.jpg 1x, https://site.com/b@2x.jpg 2x">
        <img data-src="/lazy/c.jpg">
        <img src="https://site.com/favicon.png">`;
      expect(findPageImages(html, "https://site.com/post")).toEqual([
        "https://site.com/a.jpg",
        "https://site.com/b@2x.jpg",
        "https://site.com/lazy/c.jpg",
      ]);
    });
  });

  describe("downloadPublicImage", () => {
    it("refuses an address that isn't public before fetching", async () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);
      await expect(downloadPublicImage("http://localhost/a.jpg")).rejects.toMatchObject({
        status: 400,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("won't follow a redirect to a private address", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(null, { status: 302, headers: { location: "http://10.0.0.1/a" } }),
        ),
      );
      await expect(downloadPublicImage("https://example.com/a.jpg")).rejects.toMatchObject({
        status: 400,
      });
    });

    it("says when the address is a page, not an image", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } })),
      );
      await expect(downloadPublicImage("https://example.com/post")).rejects.toMatchObject({
        status: 415,
      });
    });

    it("returns the bytes and type of an image", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(new Uint8Array([1, 2]), { headers: { "content-type": "image/png" } }),
        ),
      );
      const r = await downloadPublicImage("https://example.com/a.png");
      expect(r.mediaType).toBe("image/png");
      expect(r.bytes.byteLength).toBe(2);
    });
  });
});
