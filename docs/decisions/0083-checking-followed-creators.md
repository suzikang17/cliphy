---
type: decision
created: "2026-12-31"
title: Followed creators are checked for new posts every morning
date: "2026-12-31"
category: Product
revisit: "true"
---

# Followed creators are checked for new posts every morning

## Why this choice

A map was a snapshot: to see what a creator said since, you mapped them again and paid for all of it. The owner wants to feel caught up with the creators she picked, and asked for daily checks with the frequency in Settings.

- **Follow** is a button on a creator's page. Nobody is followed until it is pressed. Following looks at once when the map is a day old. Mapping someone again moves the follow to the new map.
- **`check-creators-cron`** runs at 12:00 UTC and starts a check for each followed creator that is due: daily (the default), weekly or off, one setting for all (`user_settings.creator_checks`). Pro only, at most 30 followed.
- **A check** reads from the day before the last read, and adds what the map doesn't hold: whole threads, videos with their notes, each an unsaved clip. Claude Haiku puts each under one of the map's existing ideas, or none.
- The ideas themselves are not rewritten. Map again does that.
- What is new is marked on Home, the list and the creator's page until the creator is opened. A creator's page keeps two weeks of finds.
- No notification.

## Options considered

- **Map the account again each day:** pays for up to hundreds of posts, and the ideas would change every morning.
- **FxTwitter's list of an account's posts (free):** answered 404 or 500 for every account tried. It is still used for threads.
- **A frequency for each creator:** more to decide, for little.

## Tradeoffs

- X: $0.0004 a post read, so a normal day is well under a cent; 50 posts at most a check. YouTube's feed is free; a new video costs about a quarter of a cent for its transcript, 10 at most a check.
- Someone who posts more than 50 times between checks loses the oldest of them.
- Replies are never picked up, even on a map made with them: the parts of a thread already held would come back as posts.
- The X scraper answers `since_time:` with an empty success. Only `since:YYYY-MM-DD` works, so a check asks by day and drops what it already has.

## Not built yet

Reddit posters as creators. New posts in Your week. Notifications.
