/**
 * One wake-up timer per coach user (ADR 0076). Setting it replaces the
 * previous moment. On Cloudflare each user's timer is a Durable Object alarm
 * (src/worker/coachTimer.ts); in local Node dev it is a setTimeout.
 * When it goes off it sends `coach/wake`, which coachWake.ts handles.
 */
import { jobs } from "./jobs.js";

export interface CoachTimer {
  set(userId: string, at: Date): Promise<void>;
}

/** Ask the coach to look at this user now: due reminders, check-in, review, next wake. */
export async function wakeCoach(userId: string): Promise<void> {
  await jobs.send({ name: "coach/wake", data: { userId } });
}

const handles = new Map<string, ReturnType<typeof setTimeout>>();

const processTimer: CoachTimer = {
  async set(userId, at) {
    clearTimeout(handles.get(userId));
    const handle = setTimeout(
      () => {
        handles.delete(userId);
        void wakeCoach(userId).catch(() => {});
      },
      Math.max(0, at.getTime() - Date.now()),
    );
    handle.unref?.();
    handles.set(userId, handle);
  },
};

let timer: CoachTimer = processTimer;

export function setCoachTimer(t: CoachTimer): void {
  timer = t;
}

export const coachTimer: CoachTimer = {
  set: (userId, at) => timer.set(userId, at),
};
