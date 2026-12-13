---
title: "Drop an image or link on the Mac menu bar icon to save it"
status: open
owner: human
ai_run: true
priority: low
effort: medium
type: feature
platform: "mac"
---

# Drop an image or link on the Mac menu bar icon to save it

Dragging an image or a link onto the Cliphy menu bar icon should save it, so anything on screen can be sent to Cliphy in one move.

## Acceptance criteria

- [ ] Dropping an image file creates an image clip (Electron Tray `drop-files`).
- [ ] Dropping an image URL from a browser fetches it and creates an image clip (`drop-text`).
- [ ] Dropping a page link saves it as a link clip.

## Notes

- The Mac app has no sign-in (uses the Mac's own key), so it can't upload like the phone. Needs a server endpoint that takes the image bytes with that key.

## Work log

- 2026-12-13: built and pushed; awaiting a hands-on check (not verified in a live browser/Mac yet).
- Server: `POST /clips/image`, `/clips/image-url`, `/clips/page-images` (87fb5a0), deployed via Vercel.
- Extension: drop zone + "Save images" picker in the side panel (57cb52f).
- Mac window image upload via API (e4337a4); menu-bar drops (be5f630).
