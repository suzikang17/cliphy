---
type: decision
created: "2026-12-31"
title: A map's videos and posts are clips, unsaved until you save them
date: "2026-12-31"
category: Data
revisit: "false"
---

# A map's videos and posts are clips, unsaved until you save them

## Why this choice

An account map read every video's transcript, wrote a short note from it and threw the transcript away, and tapping a video left for YouTube. The owner wanted to open one like any saved clip, and asked that maps and clips share one data model.

- Every video or post a map finds is a row in `clips` with **`saved_at` null**. `account_map_items.clip_id` links to it. One she had already saved is linked and left as it is.
- **The Library reads through `libraryClips()`** (`lib/library.ts`): saved clips only. `library-guard.test.ts` fails on a new query of `clips` that neither goes through it nor is listed with a reason.
- **Saving marks the row saved**, by whichever way it is saved. It takes nothing from the month's count and works at the limit.
- **Transcripts are kept**, with times, and one already on any clip of the same video is used instead of fetching it again.
- **The full summary is written the first time a clip is opened**, not for every item when the map is built: a map holds hundreds, most never opened.
- Deleting a map removes its unsaved clips that no other map links. Deleting a saved clip that a map links takes it out of the Library, with its tags and notes, and leaves it on the map.

## Options considered

- **Save everything to the Library:** one map would add hundreds of clips to it, and to search, tags and the month's count.
- **A separate table for map items with their own transcript and summary:** nothing can leak into the Library, but the clip page, summarizer and save paths would each need a second version.
- **A `status` value for unsaved:** status already says where the summary stands; an unsaved clip has one too.

## Tradeoffs

- Every new query of `clips` has to think of `saved_at`. The guard test is what holds that.
- `clips` grows by a map's size, with a transcript for each video.

## Released in two steps

Migrations run before the new Worker is live, so 061 only adds columns and functions. 064, which gives existing maps' items their clips, went out after the Worker that hides them.
