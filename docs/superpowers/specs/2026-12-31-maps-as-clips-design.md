# Map items are clips — design

Date: 2026-12-31
Status: approved by Suzi, 2026-12-31; details corrected after a review against the code the same day
Builds on: ADR 0078 (account maps)

## Intent

An account map reads a creator's videos or posts and groups them into ideas.
Tapping a video in a map only opens YouTube. Suzi wants to open it as if it
were a saved clip: its summary, its transcript, on the clip page she already
has. She also wants one data model: what a map finds is stored the way a clip
she adds is, not in a second shape beside it.

## Goals

- Every map item is a row in `clips`, with its transcript (video) or its full
  text (post).
- Tapping a map item opens the clip page. Summary and Original both work.
- A map item stays out of the Library, Inbox, search, Topics, tags, digest
  and counts until she taps Save.
- A transcript is fetched once and kept.

## Non-goals

- Changing how ideas are grouped. Grouping still reads the short notes.
- Map chat quoting transcripts. Later, now possible.
- Sharing one row between users. Clips stay per user.
- Maps on the web app or the extension. The extension's live updates listen to
  a table renamed in migration 022, so they receive nothing today; mending that
  is separate, and must come with a `saved_at` check.

## Anti-goals

- A map item showing up in the Library, or counting against the month,
  without a Save. This is the failure that matters most.
- A map writing over anything on a clip she saved (title, tags, notes,
  summary, read state).
- Paying for a full summary of every item when a map is built.

## Approaches

1. **Same table, with a saved marker (picked).** `clips.saved_at`: set when
   she saves it, null when only a map has it. Save, the clip page, transcripts
   and summaries work on it as they are. Cost: every Library-type read has to
   leave unsaved rows out.
2. **A content table shared by everyone, with a clip as a person's pointer to
   it.** The least duplication, but it splits `clips` in two under about 30
   server files, the phone, the site and the extension. Too much for this.
3. **Maps stay separate, with a transcripts table beside them.** Smallest, but
   keeps two models for the same thing and needs a second clip page.

Suzi asked for one data model and agreed to items staying out of the Library
until saved.

## Data

`clips` gains:

- `saved_at timestamptz`. Backfill to `created_at`, then set the default to
  `now()`, in that order, so existing rows keep their place and every existing
  insert (the running Worker's too, between migration and deploy) is saved
  without a change. Only the map builder writes null.
- `external_id text`: the YouTube video id or the X post id. Backfilled from
  `youtube_video_id`, and from the status id in `source_url` for posts. Set on
  every new YouTube and X clip. It is how a map finds a clip she already has,
  whatever form the link took (`twitter.com`, `x.com`, `?s=20`).
- A unique index on `(user_id, source_type, external_id)` where `saved_at is
null and deleted_at is null`, so two maps building at once share one row.
  Saved rows are not made unique: the same video saved twice is allowed today.

`account_map_items` gains `clip_id` (references `clips`, on delete set null).
It keeps its own title, date, length, thumbnail, counts and text as the map
read them: a clip she saved may lack a date, or hold a web page's text instead
of the post, and grouping and chat must not change because of it. What moves to
the clip is what was thrown away: the transcript.

A map's clip is stored with `status = 'completed'`, no `summary_json`,
`saved_at` null, no tags and no embedding.

## Behaviour

**Building a map.** For each item, link her existing clip if there is one
(saved first, then unsaved; never a deleted one), else insert an unsaved clip.
On an existing clip fill in only an empty transcript, and nothing else. Transcripts are taken from her clips first, then from any clip
of the same video, and only the rest are fetched from Apify. Transcripts are
stored with `[M:SS]` marks, like any other clip's, from the scraper's
`timestamped` lines: the summary reads its times from them. Each batch's
transcripts are saved before its notes are written, so a failed note loses
nothing. Post rows folded into a thread (`applyThreads`) remove their unsaved
clips too.

**Opening an item.** The clip page opens on the clip. The short note, or the
post's text, shows at once. If there is no full summary yet, opening asks for
one: a video runs `summarize-video`; a post is read in full first (photos,
quoted post, article, as a normal save does), then gets the summary half of
`embed-clip`. If reading it fails, the text the map found stays.
It is saved on the clip, so it is made once. A second open while it runs starts
nothing. An unsaved clip gets no tags, no embedding and no entry in the
analytics for saves.

**No transcript yet.** `summarize-video` uses the clip's own transcript, then
one from the same video in the same language, then fetches it. A reused
transcript brings that clip's title, channel and length where this one has none. If there is none, the page keeps the
title, the note if any, and Watch on YouTube, and says there is no transcript.

**Save.** Sets `saved_at`, then runs the tagging and embedding a new clip gets.
Pressing it twice does nothing more. Saving the same link any other way (share
sheet, extension, queue, batch, quick save, digest, subscriptions) marks the
unsaved clip saved instead of adding a second one, and starts the summary if it
has none.

**The month's count.** Building, opening and saving a map's item does not
count, whichever way it is saved, and is allowed at the month's limit. So `summarize-video` must know whether its run was counted: its failure
handler gives a count back today, and would give back one never taken.

**Removing.** Deleting a saved clip that a map still links clears `saved_at`,
tags, notes and the archive mark instead of deleting it, so the map stays
whole. Deleting a map deletes its unsaved clips that no other map links. Saved
clips are never touched.

**Order.** Library lists sort by `saved_at`, and the free plan's seven days
count from it. `createdAt` in API answers becomes `saved_at` when there is one,
so the apps show and sort by the day it was saved with no change.

## Keeping unsaved items out

Library reads go through one helper, `libraryClips()`, which adds the
`saved_at` filter. Everything uses it: library-topics, digest, inbox, notes,
queue, review, summaries' lists, search and tags, tabs, topics, usage,
auto-tag's tag lists, related, subscriptions, trail, viewQuery, admin counts.
Reads and writes of one clip by id (the clip page, chat, notes, translate) use
`clips` directly and work on unsaved ones.

- `match_clips` gets the same filter in SQL. `enqueue_video`'s duplicate check
  and queue position ignore unsaved rows.
- A test fails when a server file calls `from("clips")` and is not on a short
  allowlist, each entry with its reason.
- One test builds a map of items and checks that every Library-type route
  answers exactly as it did before.

## Phone

- `MapItem` gains `clipId`. The idea screen, start-with rows and chat sources
  open `/summary/<clipId>`. Installed versions ignore it and open the link.
- The clip page shows **Save** on an unsaved clip, where the saved-clip actions
  (archive, mark unread, delete, tags) are otherwise.
- The Library refetches on every `clips` change. A map adds hundreds of rows,
  so changes to unsaved rows are ignored and refetches are grouped.

## Existing maps

A second release makes unsaved clips for their items and links them, by the
same rules. It cannot be part of the first: migrations run before the new
Worker is live, and the old one would show every item in the Library, for good
if that deploy failed. Until then an item with no clip opens its link as today.
Their transcripts were never kept, so each is fetched the first time its video
is opened.

## Also fixed here

`summarize-video` looks for another clip's transcript with
`.eq("video_id", …)`. The column is `youtube_video_id`, so the query fails, the
error is ignored, and every save fetches the transcript again. This work relies
on that lookup, so it is corrected, with a test that checks the column's name.

## Size to expect

Transcripts are up to 250,000 characters. Map reads name their columns and
never use `select *`, so a 1,000-video map never loads them all.

## Release

1. Columns, filters, builder and routes. The migration changes no existing
   clip's meaning, so the old Worker keeps working if the deploy fails.
2. Once that is live: the migration that links existing maps' items.
3. The phone screens, as an update.

Add an ADR for one table with a saved marker.

## Left to the builder

Endpoint names, how the summary half of `embed-clip` is split out, insert batch
sizes, and the wording of the no-transcript line (the system's own message, no
invented copy).
