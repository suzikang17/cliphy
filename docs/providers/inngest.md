---
title: Inngest
category: Jobs
status: Switched Away
plan: "Free"
monthly_cost: 0
---

# Inngest

## Why

Serverless-native job queue. Works on Vercel without infrastructure. Free tier covers dev + early launch volume. Replaced custom polling approach.

Switched away 2026-12-13: the free tier ran out (about 83k scheduled runs a month, mostly coach crons) and every job stopped; jobs now run as Cloudflare Workflows (ADR 0074).

## Cost notes

$0 (free tier, 5k runs/mo). Idle cron baseline ~870 runs/mo after the 2026-12-05 change (subscription poll hourly, podcasts every 6h, purge daily) — every cron fire counts even when it does nothing.
