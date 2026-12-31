---
type: decision
created: "2026-12-31"
title: A Reddit user is a creator, and their posts and comments are clips
date: "2026-12-31"
category: Architecture
revisit: "true"
---

# A Reddit user is a creator, and their posts and comments are clips

## Why this choice

The owner wanted to map a Reddit poster, with comments as well as posts, clearly labelled, and inside the structure there is: everything Cliphy holds is a clip.

- `account_maps.platform` gains `reddit`, `account_map_items.kind` gains `post` and `comment`. Ideas, Ask, following, checks and deleting are the same code for all three platforms.
- **A post** is the Reddit web clip a pasted link already makes (ADR 0082). A map has only the post's own text; opening or saving it reads the comments through the same reader.
- **A comment** is a web clip titled `Comment on “the post's title”`, with `source_metadata.comment`. The label is in the clip, so the Library, search, topics, Ask and older apps all show it. Opening one writes its summary and reads nothing more.
- **Reddit's own id is the clip's `external_id`**: `t3_…` a post, `t1_…` a comment (`redditId` in shared, `clip_external_id` in migration 067, held equal by a test). A map links a thread already saved, and saving one a map holds adds no second clip. Threads saved before were given theirs.
- A map takes half posts at most, and fills the rest with comments. Someone who mostly answers still has their posts in it.

## Options considered

- **A source type for Reddit, or for comments:** older apps would meet a type they don't know. Ruled out in ADR 0082 for threads, and the same holds here.
- **A comment as a link to its whole thread:** ten cents each to read, and the thread is mostly other people.
- **Scrapers:** `clearpath/reddit-user-content-scraper` returns Reddit's own fields, with the post each comment is under. `kaitoeasyapi` is a third of the price but gave titles without text. `harshmaur` takes a start date but costs 2 cents a run before any item.

## Tradeoffs

- $0.002 a post or comment: about 20 cents for a map of 100.
- The scraper has no start date and charges for what it returns, new or not. A check reads the latest 10 (2 cents), and 50 only when all ten are new: about 60 cents a month for one followed daily.
- "Since" a date reads up to the whole limit and drops what is older.
- Reddit users can hide their history; then there is nothing to map, and the map says so.
- Opening a map's post counts toward the 30 threads a day.
