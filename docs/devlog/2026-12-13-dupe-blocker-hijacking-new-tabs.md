---
day: 78
date: 2026-12-13
phase: Growth
title: "Day 78 — The duplicate-tab blocker stopped hijacking new tabs"
---

**The duplicate-tab blocker was closing tabs you meant to open and switching you elsewhere; it now only acts on tabs opened from a link, checks before switching, and never moves tabs between windows.**

## What got done

- Fixed the duplicate-tab interceptor (`apps/extension/lib/tabs/interceptDupes.ts`) that made opening sites unreliable (ea021d9).
- Added 3 regression tests; all 491 extension tests pass, typecheck and production build clean.
- `activateTab` takes `move: false` and returns whether the tab came forward (`apps/extension/lib/tabs/activate.ts`).
- Added `tabs.move` to the shared browser mock.
- Captured follow-up features as tasks: image drop in the extension, save all images from a page, drop onto the Mac menu bar.

## Issues

- **Typed addresses counted as duplicates.** Every created tab was flagged "new", including a blank tab or Cliphy's own new-tab page. Typing (or clicking a tile to) a site already open closed your tab and switched you to the old one. Fix: only flag tabs created already pointing at a web page (`pendingUrl`/`url` is http(s)), i.e. links and other apps.
- **Switched before checking.** It activated the existing tab, then checked whether the new tab still showed the page. A tab that had moved on (redirect) yanked you away and was left open behind you. Fix: `bothStillOn` runs before switching, and again before closing.
- **Moved tabs between windows.** On browsers that ignore window focus (Dia), the panel's click fallback carried the old tab into your window, automatically. Fix: the interceptor passes `move: false` and gives up (keeps the new tab) if the window won't come forward.

## What to remember

- Not yet verified in a live browser: the Playwright headless shell can't load extensions, and full Chromium here lacks system libs. Reload the unpacked extension and confirm.
- Behance-style galleries block plain fetches (403) but a headless browser gets the full page; the image CDN serves files freely. Relevant to the save-all-images task.

---

## Commits

- ea021d9 stop the duplicate-tab blocker hijacking new tabs

## Later: image capture everywhere

- Server: `POST /clips/image` (bytes), `/clips/image-url` (server fetches, public hosts only, redirects re-checked), `/clips/page-images` (a page's main images, largest size). All work with API keys (87fb5a0).
- Fixed: `POST /clips` with `imagePath` didn't check the path was the caller's own folder; now 403 (87fb5a0).
- Extension: drop images or links anywhere on the side panel; "Save images" collects the page's images with a thumbnail picker, large ones ticked (57cb52f).
- Mac window: image upload from "+" was broken (needed a sign-in the window doesn't have); now posts bytes through the API (e4337a4).
- Mac menu bar: drop image files, image addresses or page links on the icon; pages offer "Save link" / "Save N images" (be5f630).
- Checked against the real Behance page: both the in-page collector and the server parser pick exactly the 10 gallery images at max size. Raw HTML has no rendered sizes, so the server uses `width`/`sizes="404px"` (laid-out width) to tell gallery from "more by" thumbnails; srcset density (`1.64x`) is not a width.
- Pre-existing, not from this work: 3 failing server tests (`embedding.test.ts`, `admin/users.test.ts` set-count) on main.
- Pushing `apps/mobile` triggers an EAS Update (OTA) automatically; this one only changed desktop code paths.
