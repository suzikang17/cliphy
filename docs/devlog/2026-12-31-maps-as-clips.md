---
day: 78
date: 2026-12-31
phase: Growth
title: "Day 78 — A map's videos and posts open as clips"
---

**Tapping a video or post in a map opens the clip page, with its transcript and summary and a Save button. It stays out of the Library until saved (ADR 0080).**

- **One data model.** What a map finds is stored as clips with no `saved_at`. All six ways of saving mark that row saved instead of adding a second one.
- **Transcripts are kept.** Maps fetched and threw them away. They are stored with their times, before any note is written.
- **The transcript reuse never worked:** the lookup asked for a column that doesn't exist (`video_id`), so the same video was fetched again each time. It asks for `youtube_video_id` now, in the same language.
- **Short note first.** An opened clip shows the map's note while its full summary is written.
- **Two releases,** because migrations run before the new Worker: 061 with the code, then 064 for maps built earlier.
- **A review before release found a map-breaking one:** an opening cut at 200 characters could end in half an emoji, which Postgres refuses along with the other posts sent with it. Text is cut with `lib/cut.ts` now, everywhere it is stored. Also from that review: a map clip whose summary failed offers Retry, a post keeps its old summary until the new one is written, and one that can't be read is no longer summarized from its link.
