import { DEFAULT_COACH_SETTINGS } from "@cliphy/shared";
import { jobs } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";
import { logger } from "../lib/logger.js";
import { coachTimer, wakeCoach } from "../lib/coachTimer.js";
import { workHoursOf } from "../services/coach/reminders.js";
import { hhmm } from "../services/coach/time.js";
import { nextWake, type WakeInput } from "../services/coach/wake.js";
import { checkInWith } from "./coachCheckins.js";
import { fireDue, reconcileReminders, reviewUser } from "./coachReminders.js";
import { sweepRuns } from "./coachRuns.js";
import { sweepBundles } from "./processBundle.js";

const log = logger.child({ fn: "coach-wake" });

type Row = Record<string, unknown>;

/** Everything nextWake needs about one user. */
export async function wakeInput(userId: string): Promise<WakeInput> {
  const [settingsRes, userRes, remindersRes] = await Promise.all([
    supabase.from("coach_settings").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("users").select("coach_enabled").eq("id", userId).maybeSingle(),
    supabase
      .from("coach_reminders")
      .select("status, fire_at, sent_at")
      .eq("user_id", userId)
      .in("status", ["scheduled", "sent", "delivered"])
      .limit(500),
  ]);
  const row = (settingsRes.data as Row | null) ?? {};
  const d = DEFAULT_COACH_SETTINGS;
  const reminders = (remindersRes.data as Row[]) ?? [];
  return {
    timezone: (row.timezone as string) || d.timezone,
    quietStart: hhmm((row.quiet_start as string) ?? d.quietStart),
    quietEnd: hhmm((row.quiet_end as string) ?? d.quietEnd),
    reviewDow: (row.review_dow as number) ?? d.reviewDow,
    reviewTime: hhmm((row.review_time as string) ?? d.reviewTime),
    // Check-ins need a timezone the user actually set.
    work: row.timezone ? workHoursOf(row) : null,
    coachEnabled: Boolean((userRes.data as Row | null)?.coach_enabled),
    scheduled: reminders.filter((r) => r.status === "scheduled").map((r) => r.fire_at as string),
    awaiting: reminders
      .filter((r) => r.status !== "scheduled" && r.sent_at)
      .map((r) => r.sent_at as string),
  };
}

/**
 * One user's coach timer went off (or something changed that moves it): send
 * what is due, check in if it is the moment, send the weekly review if it is
 * the hour, then set the timer for the next moment anything could be due.
 * Replaces the minute, quarter-hour and hourly crons of ADR 0055.
 */
export const coachWake = jobs.define(
  {
    id: "coach-wake",
    retries: 2,
    // One run per user at a time; reminder claims are guarded anyway.
    concurrency: [{ key: "event.data.userId", limit: 1 }],
    triggers: [{ event: "coach/wake" }],
  },
  async ({ event, step }) => {
    const { userId } = event.data as { userId: string };
    const fired = await fireDue(step, userId);
    const input = await step.run("load", () => wakeInput(userId));

    if (input.coachEnabled) {
      await step.run("check-in", () => checkInWith(userId, new Date()));
      await step.run("review", () => reviewUser(userId, new Date()));
    }

    const at = await step.run("arm", async () => {
      // Reload: sending changed the reminders this wake is timed by.
      const next = nextWake(await wakeInput(userId), new Date());
      await coachTimer.set(userId, next);
      return next.toISOString();
    });
    return { ...fired, next: at };
  },
);

/**
 * Hourly safety net: plan reminders a failed write left out, wake every coach
 * user (a timer lost to a bad deploy is set again), re-announce coach bundles
 * left unread, and fail runner runs that went quiet.
 */
export const coachSafety = jobs.define(
  { id: "coach-safety", retries: 1, triggers: [{ cron: "0 * * * *" }] },
  async ({ step }) => {
    const repaired = await step.run("reconcile", () => reconcileReminders());

    const woken = await step.run("wake-all", async () => {
      const ids = new Set<string>();
      const [{ data: coachUsers }, { data: reminderUsers }] = await Promise.all([
        supabase.from("users").select("id").eq("coach_enabled", true),
        supabase
          .from("coach_reminders")
          .select("user_id")
          .in("status", ["scheduled", "sent", "delivered"])
          .limit(1000),
      ]);
      for (const u of (coachUsers as { id: string }[]) ?? []) ids.add(u.id);
      for (const r of (reminderUsers as { user_id: string }[]) ?? []) ids.add(r.user_id);
      for (const id of ids) {
        await wakeCoach(id).catch((err) =>
          log.warn("Could not wake a coach user", { userId: id, err: String(err) }),
        );
      }
      return ids.size;
    });

    const bundles = await step.run("sweep-bundles", () => sweepBundles());
    const runs = await step.run("sweep-runs", () => sweepRuns(new Date()));
    return { repaired, woken, bundles, ...runs };
  },
);
