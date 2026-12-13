import type { WorkHours } from "./checkins.js";
import { REMINDER_DEFAULTS } from "./reminderPlan.js";
import { addDays, inQuietHours, localParts, zonedToUtc } from "./time.js";

/**
 * When one person's coach timer should next wake (ADR 0076). The timer runs
 * their due reminders, re-sends, check-in and weekly review, then asks this
 * for the next moment anything could be due.
 */
export interface WakeInput {
  timezone: string;
  quietStart: string;
  quietEnd: string;
  reviewDow: number;
  reviewTime: string;
  /** Check-ins only happen with working hours and a timezone the user set. */
  work: WorkHours | null;
  coachEnabled: boolean;
  /** fire_at of every scheduled reminder. */
  scheduled: string[];
  /** sent_at of every reminder sent and not yet answered. */
  awaiting: string[];
}

/** Never sooner than this: a wake that finds work it cannot do yet must not spin. */
export const MIN_WAKE_MS = 60_000;
/** Never later than this, so a lost update costs at most a day. */
export const MAX_WAKE_MS = 24 * 60 * 60_000;
/** Inside working hours, how often check-ins are considered. */
export const CHECKIN_EVERY_MS = 15 * 60_000;

export function nextWake(input: WakeInput, now: Date): Date {
  const t = now.getTime();
  const tz = input.timezone;
  const candidates: number[] = [];

  // Planned reminders already respect quiet hours.
  for (const at of input.scheduled) candidates.push(Date.parse(at));

  const outOfQuiet = (at: number): number => {
    const local = localParts(new Date(at), tz);
    if (!inQuietHours(local.time, input.quietStart, input.quietEnd)) return at;
    let end = zonedToUtc(local.date, input.quietEnd, tz).getTime();
    if (end <= at) end = zonedToUtc(addDays(local.date, 1), input.quietEnd, tz).getTime();
    return end;
  };

  for (const sentAt of input.awaiting) {
    candidates.push(outOfQuiet(Date.parse(sentAt) + REMINDER_DEFAULTS.unackedResendMs));
  }

  if (input.coachEnabled) {
    const local = localParts(now, tz);
    const work = input.work;
    if (work) {
      const startToday = zonedToUtc(local.date, work.start, tz).getTime();
      const endToday = zonedToUtc(local.date, work.end, tz).getTime();
      if (work.days.includes(local.dow) && t >= startToday && t < endToday) {
        candidates.push(outOfQuiet(t + CHECKIN_EVERY_MS));
      } else {
        for (let d = 0; d <= 7; d++) {
          if (!work.days.includes((local.dow + d) % 7)) continue;
          const start = zonedToUtc(addDays(local.date, d), work.start, tz).getTime();
          if (start > t) {
            candidates.push(outOfQuiet(start));
            break;
          }
        }
      }
    }

    // The weekly review goes out in the review hour of the review day.
    for (let d = 0; d <= 7; d++) {
      if ((local.dow + d) % 7 !== input.reviewDow) continue;
      const at = zonedToUtc(addDays(local.date, d), input.reviewTime, tz).getTime();
      if (at > t) {
        candidates.push(outOfQuiet(at));
        break;
      }
    }
  }

  const earliest = candidates.length > 0 ? Math.min(...candidates) : Infinity;
  return new Date(Math.min(Math.max(earliest, t + MIN_WAKE_MS), t + MAX_WAKE_MS));
}
