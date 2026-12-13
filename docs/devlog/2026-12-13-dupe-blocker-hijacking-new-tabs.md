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

## Later: sharing from the phone without opening the app; faster Library start

- **Why sharing was slow:** `expo-share-intent`'s extension opens the whole app for every share; the save (ADR 0069) was instant but waited on a cold start, and left you in Cliphy.
- **Share sheet saves by itself** ([ADR 0075](../decisions/0075-share-sheet-saves-without-opening-the-app.md), 02d601c): patched controller (`patches/expo-share-intent@6.0.0.patch`), local module `apps/mobile/modules/cliphy-share-store`, share-only key scope + migration 055 (cd80a3c). Prebuild on Linux confirmed the patched controller lands in `ios/ShareExtension` and the module autolinks; the Swift itself is first compiled by the EAS build.
- **Faster first load** (e473228, 8317866): `GET /queue` returned every clip with full text and translations, signing image links one call each. Now `?lean=1` (text cut to 800 chars, no translations, short summary) and one `createSignedUrls` call. The phone opens on the last 200 clips kept on the device, then refreshes; no Supabase `getUser` call at start; usage no longer blocks the list; subscription refresh waits 3 s.
- TestFlight build started from 02d601c (GitHub run 49143862314).

## What to remember (phone)

- Pushing a migration applies it in production on the Vercel build; 055 is name-independent (drops whatever check covers `scope`) and tested in pglite.
- `expo-share-intent` is pinned to 6.0.0 because the patch is keyed to that version.
- The new JS ships OTA only to builds with the new native fingerprint; older installs keep the old behaviour until they update from TestFlight.

## Later: Library a page at a time

- `GET /queue` takes `?limit`, `?offset`, `?category` and answers `nextOffset` (9b4288e); without `limit` it is unchanged for the extension and web.
- The phone loads 30 clips, then the next 30 near the end of the scroll; category chips filter on the server; a refresh replaces the top page and keeps what was scrolled to (`lib/libraryPages.ts`). The skeleton cards are replaced by `ClipLoader` (three hopping cards and changing lines; holds still with Reduce Motion) (2cc8334).
- Checked in the Mac app's browser preview (fake data) with the list request held back: loader, then list.
- TestFlight build from 02d601c succeeded (run 49143862314), so the patched share-extension Swift compiles.

## Later: saving a website like a video

- The header's small "Save images" link was the wrong shape. The panel now opens on a page card for any website (not YouTube), like the video card: title, site, a full-width **Save to Cliphy** (as ⌘⇧S, with the page read in the tab) and **Save images from this page** (the picker, which saves the link too). `components/PageCard.tsx`; the picker opens through `requestPageImages()`.
- Right-click: **Add to Cliphy** on any page saves it (still queues a video on YouTube); **Save image to Cliphy** saves the image with the page as its source, then the page as a link (`runQuickSave(..., { image })`, same toast). Menus are rebuilt with `removeAll()` on install and update.
- Tests: 509 extension tests pass; not clicked through in a real browser (no extension loading here).

## Later: the Library grid on the Mac and the web

- Tried a restyle of the phone cards (content-as-card, from mymind/Cosmos/Pinterest on Mobbin) with a before/after board. The owner kept the phone cards as they were: the grid already existed there. Only the note kind changed: 🎙️ with the length, or 📝, under the card (269c6cf).
- Mac app: the grid takes 2-5 columns by its measured width (`feedColumns`, now in `@cliphy/shared`), and the desktop shell lets `/coach/library` use the window's width like Projects (269c6cf).
- Web app: the dashboard opens on a masonry grid with the phone's cards (`apps/web/src/components/LibraryGrid.tsx`); List keeps the rows for tags and bulk actions; the choice is remembered. The page widens in grid view.
- Checked with screenshots: Mac preview at 1280 and 1600 px; web dashboard at 1280, 1600 (dark) and 390 px, signed in with a stand-in session and sample API answers.
- Noticed: in List view, saved posts show as blank rows (no title). Not fixed.
