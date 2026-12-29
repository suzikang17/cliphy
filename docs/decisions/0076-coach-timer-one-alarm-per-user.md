---
type: decision
title: "Coach timer: one Durable Object alarm per user replaces the coach crons"
date: 2026-12-13
category: Server
revisit: false
---

> **Superseded by [ADR 0077](0077-remove-the-coach-from-cliphy.md):** the coach was removed from Cliphy on 2026-12-29. Kept as history.

> Supersedes the scheduling half of [ADR 0055](0055-coach-reminders-minute-cron-with-claim-by-update.md) (the reminder rows, their statuses and phone delivery reports stay). Part of the move to Cloudflare ([ADR 0074](0074-move-server-and-jobs-to-cloudflare-workers.md)).

## Why this choice

The coach ran on six crons: reminders every minute, check-ins every 15 minutes, the weekly review hourly, reconcile every 10 minutes, the runner sweep every 5, the bundle sweep every 10. That is about 2,100 runs a day for one user, most finding nothing, and it is what used up the Inngest free tier. The owner's call: setting, cancelling and re-setting one timer is cheaper than polling thousands of times a day.

- **One timer per user.** `CoachTimerObject` (`src/worker/coachTimer.ts`) is a Durable Object named by the user id, holding one alarm. Setting it replaces the previous moment.
- **The alarm sends `coach/wake`.** The `coach-wake` job (`functions/coachWake.ts`, one run per user at a time) sends that user's due reminders and re-sends (`fireDue`), checks in (`checkInWith`), sends the weekly review if it is the hour (`reviewUser`), then sets the timer from `nextWake`.
- **`nextWake` is a pure function** (`services/coach/wake.ts`): the earliest of a scheduled reminder, a re-send two hours after sending (moved out of quiet hours), the next 15 minutes inside working hours or the next working morning, and the weekly review. Never sooner than a minute (a wake that cannot act yet cannot spin), never later than a day.
- **Changes wake it too.** `syncTaskReminders` (when it planned or cancelled anything) and saving coach settings send `coach/wake`, so a new reminder sets the timer at once.
- **One hourly safety job** (`coach-safety`): reconcile missing reminders, wake every coach user and everyone with a pending reminder (a timer lost to a bad deploy is set again within the hour), re-announce unread bundles, fail silent runner runs.
- **Local Node dev** uses a `setTimeout` timer (`lib/coachTimer.ts`); the interface is `coachTimer.set(userId, at)`.

Proven in `wrangler dev`: the hourly cron woke the user, the job set the alarm for a reminder 75 seconds out, and the alarm fired at that second and sent it.

## Options considered

- **Keep the minute cron on Cloudflare** — crons are free on Workers Paid, so cost is not the issue; but it is still 1,440 wakes a day per user that find nothing, and each starts a Workflow.
- **Supabase `pg_cron` calling the API** — still polling, and a second scheduler to watch.
- **A Workflow per reminder that sleeps until `fire_at`** — every re-plan would have to find and cancel sleeping instances; one alarm per user is one thing to replace.
- **One Durable Object alarm per user (chosen).**

## Tradeoffs

- Gain: a user with nothing due costs one wake a day plus the hourly safety; a working day of check-ins is about 32 wakes instead of 96, and reminders fire at their second, not the next minute.
- Gain: the scheduling rule is one tested function instead of being spread across six cron conditions.
- Give up: a code path that changes reminders or settings without waking the coach leaves the timer late by up to an hour (the safety job). The two known writers wake it.
- Give up: the safety job still wakes every coach user hourly; at many users this becomes a fan-out worth replacing with "re-arm only timers with no alarm set".
- Weekly review still matches on the review hour, as before: a review hour inside quiet hours never sends.
