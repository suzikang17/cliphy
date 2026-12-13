---
title: "Save all images from the current page"
status: open
owner: human
ai_run: true
priority: medium
effort: medium
type: feature
platform: "extension"
---

# Save all images from the current page

An action in the extension that collects every image on the open page (e.g. a Behance gallery) and saves them, at their largest size, as image clips.

## Acceptance criteria

- [ ] Collects all `<img>` and `srcset` images, picking the largest variant of each.
- [ ] Scrolls or otherwise loads lazy images before collecting.
- [ ] Skips icons/tiny images; shows the count before saving.
- [ ] Each saved image becomes an image clip.

## Notes

- Depends on the per-image saving from the extension image drop task.
- Runs in the user's real tab, so sites that block bots (Behance returns 403 to plain fetches) still work.
- Today `extractPage.ts` keeps only `og:image`.

## Work log

- 2026-12-13: built and pushed; awaiting a hands-on check (not verified in a live browser/Mac yet).
- Server: `POST /clips/image`, `/clips/image-url`, `/clips/page-images` (87fb5a0), deployed via Vercel.
- Extension: drop zone + "Save images" picker in the side panel (57cb52f).
- Mac window image upload via API (e4337a4); menu-bar drops (be5f630).
