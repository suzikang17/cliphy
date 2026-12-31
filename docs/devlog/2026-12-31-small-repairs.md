---
type: devlog
created: "2026-12-31"
title: Small repairs, extension live updates and a clean test run
---

# Small repairs: extension live updates and a clean test run

- **Extension live updates listened to a table that no longer exists** (`summaries`, renamed `clips` in migration 022). They listen to `clips` now. The side panel no longer puts any changed clip at the top: a clip deleted or archived elsewhere leaves the list, and an older clip that isn't loaded stays out (`lib/liveClips.ts`).
- **Page card:** "Saved ✓" could be wiped by the reset for a new page, or show on the next page when a save ended late. The message is kept with its page. This was also a test that failed about half the time.
- **A new database can be built from the migrations again.** Four columns had been added to production by hand: `video_channel` and `video_duration_seconds` (now in 022, which production has already run), `clips.chat_messages` and `podcast_episodes.transcript_url` (063). Checked on an empty Postgres 17: all 61 files apply.
- **Tests:** the embedding test expected the model before voyage-3.5; two admin tests covered the "set count" control removed in d8b3092. The live smoke test cleaned up the old table name.

The extension change reaches Chrome with the next extension build.
