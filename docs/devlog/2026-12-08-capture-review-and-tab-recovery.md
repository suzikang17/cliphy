---
title: Capture, review, creator research, and recoverable tab cleanup
date: 2026-12-08
phase: Library and browser workflow
---

**Reduced capture friction, repaired tweet image handling, and added review, creator research, and recoverable idle-tab cleanup.**

## What got done

- Reused the mobile outbox for shortcut links and replaced save-confirmation alerts with a brief notice.
- Applied Jev's existing tag-selection path to enriched tweets/web/image clips.
- Added shared media selection and image-load fallbacks; corrected web cards and detail views that assumed every source was YouTube.
- Added private creator dossiers, paginated provider imports, background synthesis, sourced questions, and a prioritized clip review queue.
- Added local archive records, optional hourly cleanup, context summaries, restore controls, and timestamped page history.
- Made automatic duplicate detection conservative about URL views and redirects; reused cross-window activation handling.

## Decisions

- Saved archive records before closing tabs and rechecked current browser state before removal.
- Used explicit coverage reporting for creator research instead of claiming complete platform history.
- Kept new review state separate from clip tags and content so completion did not delete or rewrite saved sources.

## Issues

- Live credentials and database access were unavailable, so migrations and external integrations remain undeployed/unverified.
- Cloud Chromium blocked unpacked extensions by managed policy. Browser checks covered the web screens with fixture data; extension logic was tested with browser API mocks.
- Full tests retained three known pre-existing failures. The drag/drop event exception was fixed.

## What to remember

- See `docs/capture-review-and-creators.md` for rollout, iPhone shortcut setup, coverage limits, and validation.
- True one-tap capture inside X needs a separately authorized bookmark-sync integration. YouTube research now attempts captions, with explicit unavailable/truncated coverage and provider limits.
