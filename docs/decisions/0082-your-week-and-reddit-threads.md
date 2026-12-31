---
type: decision
created: "2026-12-31"
title: The weekly digest becomes Your week, and Reddit threads are read through Apify
date: "2026-12-31"
category: Product
revisit: "true"
---

# The weekly digest becomes Your week, and Reddit threads are read through Apify

## Why this choice

The digest was up to five new videos. The owner wanted a look back worth opening every week, and to save Reddit threads with their comments.

**Your week** (`/weekly-digest`, linked from Home, opened by Sunday's notification):

- What you were into: two or three sentences written by Claude from what was saved and opened in seven days.
- Topics that grew, creators added, unread clips to open first with a reason, then new videos and podcast episodes to save or skip.
- Everything but the opening words and the unread picks is counted, so the page stands when Claude can't be reached. The topics are grouped again first when clips were saved since.
- A recap is stored once a day per person (`weekly_recaps`) and made before the videos, so a week with no new uploads still has one. Clips read since are left out when it is shown.
- The Inbox screen is gone: its suggestions are here, its unread clips are All clips, Unread. `GET /api/inbox` stays for older apps and for Mark all read.

**A Reddit thread** is a web clip whose address is a thread. It is read with Apify (`clearpath/reddit-post-comments-bulk-scraper`): the post and its top 100 comments, each reply under its parent. The summary says what people agree on and where they disagree.

## Options considered

- **Reddit's own pages and feeds:** answer 403 to a server.
- **`automation-lab/reddit-scraper`:** 7 cents a thread instead of 10, but it couldn't open `redd.it` links or some of the app's share links.
- **A source type of its own for Reddit:** installed extensions and Mac apps would meet a type they don't know. A web clip shows properly everywhere.
- **Following subreddits:** not wanted now.

## Tradeoffs

- About 10 cents a thread, from Apify's $19 monthly credit. One person can read 30 a day.
- Another company's scraper can break or stop, and Reddit may object to scraping. A thread that can't be read stays as its link, with Retry.
- The thread is a snapshot: later comments come only with a new read.

## Not built yet

New posts from creators already mapped. A Reddit filter in All clips: threads are under Articles.
