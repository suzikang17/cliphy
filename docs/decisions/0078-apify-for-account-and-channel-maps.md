---
type: decision
created: "2026-12-29"
title: Apify for X account and YouTube channel maps
date: "2026-12-29"
category: Data
revisit: "true"
---

# Apify for X account and YouTube channel maps

## Why this choice

The planned maps (an X account's or a YouTube channel's posts grouped by idea, with a thesis and what to read) need an account's whole history, which none of Cliphy's free sources give: Twitter's embed service and FxTwitter read one tweet by its link, FxTwitter's profile timeline returned 404/500, and X shows logged-out visitors only a few posts. Apify's store has well-used scrapers for each job, on one account and one bill.

Test on 2026-12-29 (Starter plan, $19/month credit; whole test about $0.88):

- `apidojo/tweet-scraper`: by handle, 707 tweets back 4 months, half retweets ($0.28). By search, `from:<handle> since:… until:… -filter:retweets` in date windows, it reached back to 2015: 1,500 tweets, no duplicates, $0.40 per 1,000. Replies were 70% of those, so maps should also add `-filter:replies`. One window (Jan 2023) returned a single tweet; check gaps in the build. The free plan caps it at 10 tweets.
- `johnvc/YoutubeTranscripts`: 3 of 3 transcripts in 8 s, including oEqDr8Qe-Fk, which Cliphy's own InnerTube fetch was failing on with YouTube's bot check; about $0.0025 a video. It also lists a channel's latest videos (50 in 5 s), with no upload dates.
- `streamers/youtube-channel-scraper` takes an oldest date, for maps by date.

## Options considered

- Official X API: allowed and stable, about $0.005 a tweet (about 12× Apify), and said to stop at roughly the last 3,200 tweets.
- SocialData or twitterapi.io: about $0.15–0.20 per 1,000 tweets, X only.
- Bright Data: a company-run scraper for each site and court wins against Meta and X, but about $1.50 per 1,000 records and logged-out only, so likely shallow on X.
- Oxylabs group (Oxylabs, Decodo, ScrapingBee): good for pages and YouTube transcripts, no X scraper.
- Firecrawl and ScraperAPI: refuse social sites, or fail on them.
- The extension reading the profile in the user's Chrome: free, but browser only.

## Tradeoffs

- Gains: full X history and YouTube in one account; cheap (a map is about $0.25–2 in scraping); Instagram, TikTok, LinkedIn and Reddit available later on the same account.
- Costs: a $19+/month plan; unused credit doesn't roll over; each scraper is one outside developer's work, and the X one breaks X's terms on its side, so it can fail for a while. The map code calls scrapers through one module so a source can be swapped (official X API as the backup).
- Single tweets stay on the free sources: Apify charges $0.05 per single-tweet lookup (`apidojo/twitter-scraper-lite`). Apify transcripts are a candidate fallback for saved videos that hit the bot check.
