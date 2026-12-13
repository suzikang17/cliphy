---
title: Cloudflare Workers
category: Hosting
status: Active
plan: "Workers Paid"
monthly_cost: 5
date_evaluated: 2026-12-13
---

# Cloudflare Workers

## Why

One Worker serves the API, the site and every background job (ADR 0074). Workflows run long, retried, step-by-step jobs; Durable Objects hold the job gates and one coach timer per user (ADR 0076); cron triggers are free. Replaced Vercel (hosting) and Inngest (jobs) after the Inngest free tier ran out and stopped every job. DNS for cliphy.app was already on Cloudflare.

## Cost notes

$5/month Workers Paid: 10M requests, 30M CPU-ms, Workflows and Durable Objects included at this volume. Cron fires and alarms are not billed per run the way Inngest runs were.
