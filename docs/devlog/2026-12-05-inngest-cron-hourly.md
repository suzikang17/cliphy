---
date: 2026-12-05
tags: [infra, cost]
title: "Subscription poll cron 15 min → hourly (Inngest free tier)"
---

**Inngest emailed that we'd used 50% of the free plan; nearly all of it was idle cron runs, so the subscription poll now runs hourly.**

## What got done

- Audited usage (last 30 days): 95 users, 13 active, all 148 clips from one account; 0 active subscriptions, 0 podcast feeds, 0 Google-connected users.
- Changed `poll-subscriptions-cron` from `*/15 * * * *` to `0 * * * *` and dropped the "hourly cycle" branch — discovery now runs every fire.

## Decisions

- Throttle the cron instead of early-returning on zero subscriptions: Inngest bills the cron fire itself, so a no-op run still counts.

## What to remember

- Idle cron baseline was ~3,030 runs/mo (poll 2,880 + podcasts 120 + purge 30) — ~60% of the 5k free tier with zero users. Now ~870/mo.
- Any new cron counts against the free tier at (fires/day × 30) regardless of work done.
