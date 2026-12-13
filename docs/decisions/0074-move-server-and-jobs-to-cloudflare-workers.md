---
title: "Move the server, background jobs and site from Vercel + Inngest to Cloudflare Workers"
date: 2026-12-13
category: Infrastructure
revisit: false
---

## Why this choice

Every tweet saved since about 2026-12-09 sat at "processing": the Inngest free
quota ran out mid-month and every background job stopped silently, the
10-minute safety sweep included. Our own crons spent most of that quota before
any real work — about 83k scheduled runs a month, roughly 60k of them the
coach (a minute cron for reminders plus five more sweeps), for one user.

The domain already sits on Cloudflare (task 0099) and the long-term plan is to
host everything there. Hono runs natively on Workers, and Cloudflare covers
what Inngest gave us:

| Inngest                      | Cloudflare                                                 |
| ---------------------------- | ---------------------------------------------------------- |
| `step.run` jobs with retries | **Workflows** (`step.do`, per-step retries, durable state) |
| cron triggers                | **Cron Triggers**                                          |
| per-reminder timers          | **Durable Object alarms** (one per user)                   |

Long jobs fit: Workers bill **CPU** time (up to 5 min per step), not wall time,
and our jobs mostly wait on fetch, Claude and the transcription service.

Decided with the user 2026-12-13:

- Move **everything** that can move; no Inngest, no Vercel afterwards.
- **YouTube proxy:** Workers' `fetch` cannot use an HTTP proxy (undici
  `ProxyAgent`). A small relay on the devbox (beside the transcription
  service) forwards through Decodo.
- **Images:** `sharp` cannot run on Workers; **Cloudflare Images** resizes.
- **Coach web build** (/chat, /projects, /coach/\* on the site): dropped for now.
  The coach itself stays (phone app).
- **Coach timing:** one alarm per user at their next due moment (reminder,
  re-send check, check-in, weekly review), re-armed whenever their tasks,
  reminders or settings change. Supersedes the minute cron in ADR 0055.

## Options considered

- **Pay for Inngest.** Rejected by the user; and the waste (polling) stays.
- **Cut cron frequency on Inngest.** Stopgap only; still polling, and we are leaving.
- **Jobs on Cloudflare, API stays on Vercel.** Two deploys, two secret stores,
  cross-host calls for every event. Rejected for one move.
- **Supabase `pg_cron` for coach timing.** Free, but still polling, and thrown away later.
- **Queues instead of Workflows for single-step jobs.** Workable, but one
  mechanism for all event jobs is simpler; Workflows give retries per step.
- **A VPS (Node, BullMQ/pg-boss).** Keeps Node APIs (sharp, undici), but adds a
  box to run and patch; against the "all on Cloudflare" goal.

## Tradeoffs

- **Gain:** no per-run quota cliff; idle costs nothing (coach runs only when
  something is due); one platform for site, API, jobs and DNS; Workers Paid is
  $5/month.
- **Give up:** the Inngest dashboard (Workflows has a smaller one in the
  Cloudflare dashboard); Node-only libraries (sharp, undici proxy,
  `@sentry/node` → `@sentry/cloudflare`).
- **Keeps a thin shim:** job code keeps its `createFunction` / `step.run` /
  `send` shape over one generic Workflow, so 25 jobs move without rewrites.
  It is ~150 lines, not a job platform.
- **New moving part:** the devbox proxy relay; if the devbox is down, YouTube
  transcripts fail (they already depend on the devbox for transcription).
- Coach reminders become exact to the second instead of up to a minute late.
