---
type: provider
title: Apify
category: Data
status: Active
plan: "Starter ($19/mo credit) + per-result scraper fees"
monthly_cost: 19
date_evaluated: 2026-12-29
---

# Apify

## Why

Scrapers for whole X accounts and YouTube channels, for account and channel maps (ADR 0078), and Reddit threads (ADR 0082). One account covers other sites later.

## Scrapers in use

- `apidojo/tweet-scraper`: $0.40 per 1,000 tweets. Search in date windows for full history. `since:YYYY-MM-DD` works; `since_time:` returns an empty success. No minimum charge, and an empty run is free (measured 2026-12-31).
- `johnvc/YoutubeTranscripts`: about $0.0025 per transcript; also lists a channel's videos.
- `streamers/youtube-channel-scraper`: $0.50–1.30 per 1,000 videos; takes an oldest date.
- `clearpath/reddit-post-comments-bulk-scraper`: $0.003 per thread plus $0.99 per 1,000 comments, about $0.10 for 100. Takes share links and `redd.it`; answers `_status: not_found` for a thread that isn't there. 5 to 10 seconds.

- `clearpath/reddit-user-content-scraper`: $0.002 per post or comment, newest first, no start date. `_status` is `found`, `not_found` or `unavailable`; the last can pass on a second try.
- `clearpath/reddit-profile-scraper`: $0.002 for a user's picture.

## Cost notes

The free plan caps the X scraper at 10 tweets and some scrapers can't be called from code on it. Starter's $19 monthly credit covers the scraper fees; unused credit expires each month. Token: 1Password, vault platform, item "cliphy", field "apify pat".
