---
type: devlog
day: 80
created: "2026-12-31"
title: "Day 80 — New posts from the creators you follow"
date: "2026-12-31"
phase: Growth
---

# Day 80 — New posts from the creators you follow

- **Follow** on a creator's page. Followed creators are checked every morning, and new posts and videos join the map under its ideas. Daily, Weekly or Off in Settings (ADR 0083).
- New ones are marked on Home, in Creators and on the creator's page until it is opened.
- All clips has a Reddit filter, and Articles leaves the threads out.
- Settings' "Following" is now "Channels and podcasts", so it isn't mistaken for following a creator.
- `build-map` and the new `check-creator` job share `map-steps.ts`.

**Learned:** the X scraper takes `since_time:` and answers with a successful, empty run. Tested against accounts that had posted that day: nothing by time, the right posts by date. An empty success needs a check against something known to be there.
