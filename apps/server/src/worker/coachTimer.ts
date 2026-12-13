/**
 * One Durable Object per coach user, holding that user's wake-up alarm
 * (ADR 0076). Setting the alarm replaces the previous one; when it fires it
 * sends `coach/wake`, whose job sends what is due and sets the next alarm.
 */
import { DurableObject } from "cloudflare:workers";
import { wakeCoach, type CoachTimer } from "../lib/coachTimer.js";

export class CoachTimerObject extends DurableObject {
  async set(userId: string, at: number): Promise<void> {
    await this.ctx.storage.put("userId", userId);
    await this.ctx.storage.setAlarm(at);
  }

  async alarm(): Promise<void> {
    const userId = await this.ctx.storage.get<string>("userId");
    // A throw here makes Cloudflare retry the alarm, with backoff.
    if (userId) await wakeCoach(userId);
  }
}

export function durableCoachTimer(ns: DurableObjectNamespace<CoachTimerObject>): CoachTimer {
  return {
    async set(userId, at) {
      await ns.getByName(userId).set(userId, at.getTime());
    },
  };
}
