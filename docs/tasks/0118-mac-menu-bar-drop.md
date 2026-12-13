---
title: "Drop an image or link on the Mac menu bar icon to save it"
status: open
owner: human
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
