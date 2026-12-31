---
type: devlog
day: 78
created: "2026-12-31"
title: "Day 78 — The phone opens on Home, with a glass search bar in place of tabs"
date: "2026-12-31"
phase: Growth
---

# Day 78 — The phone opens on Home, with a glass search bar in place of tabs

## What changed

- Home (creators, recently saved, topics) replaces Inbox and Library as where the app opens.
- A glass bar at the bottom searches clips, creators' ideas and topics, or saves a pasted link. It shrinks on the way down a page.
- All clips groups by day and filters by unread, source and category on the server. `GET /queue/counts` gives the totals.
- A creator's page is a plain list of ideas that open in place, with Ask at the bottom.
- Settings, Following and Podcasts got a Back button: they had relied on the tab bar.

## Found on the way

- The clip list never sent `read_at`, so the Library drew every clip as unread. It does now.
- A refresh ordered clips by when they were made, not saved. A clip saved from an old map could drop everything below it from the list.
- `expo-glass-effect` was already in the phone's build through expo-router, so Apple's glass shipped as an update: the fingerprint didn't change.
- Archived clips still come back in the clip list after a refresh: the list doesn't look at `archived_at`. Not changed.

See ADR 0081.
