---
title: "Drag an image onto the extension to save it"
status: open
owner: human
priority: medium
effort: medium
type: feature
platform: "extension"
---

# Drag an image onto the extension to save it

Dropping an image on the side panel should save it as an image clip, the same as the phone's image capture, so images can be collected without screenshots.

## Acceptance criteria

- [ ] Dropping an image file (Finder/desktop) on the side panel creates an image clip.
- [ ] Dropping an image dragged from a web page (arrives as a URL) fetches the full image and creates an image clip.
- [ ] Several images dropped at once each become a clip.
- [ ] A failure shows the system's message or plain "Error".

## Notes

- Reuse the mobile path: upload to storage, then `POST /clips { imagePath }` → `createImageClip` (`apps/mobile/lib/uploadImage.ts`).
- Fetching a page's image from the extension may need host permissions.
