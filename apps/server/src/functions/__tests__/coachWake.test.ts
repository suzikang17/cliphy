import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { makeDb, type FakeDb, type Op } from "../../routes/coach/__tests__/helpers.js";

let db: FakeDb;
vi.mock("../../lib/supabase.js", () => ({ supabase: { from: (t: string) => db.from(t) } }));
vi.mock("../../lib/jobs.js", () => ({
  jobs: { define: (c: unknown, fn: unknown) => Object.assign(fn as object, { config: c }) },
}));
vi.mock("../../lib/logger.js", () => ({
  logger: { child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) },
}));
const timerSet = vi.fn();
const wake = vi.fn();
vi.mock("../../lib/coachTimer.js", () => ({
  coachTimer: { set: (...a: unknown[]) => timerSet(...a) },
  wakeCoach: (...a: unknown[]) => wake(...a),
}));
const fireDue = vi.fn();
const reviewUser = vi.fn();
const reconcile = vi.fn();
vi.mock("../coachReminders.js", () => ({
  fireDue: (...a: unknown[]) => fireDue(...a),
  reviewUser: (...a: unknown[]) => reviewUser(...a),
  reconcileReminders: () => reconcile(),
}));
const checkIn = vi.fn();
vi.mock("../coachCheckins.js", () => ({ checkInWith: (...a: unknown[]) => checkIn(...a) }));
vi.mock("../coachRuns.js", () => ({ sweepRuns: async () => ({ failed: 0, quiet: 0 }) }));
vi.mock("../processBundle.js", () => ({ sweepBundles: async () => 0 }));

const { coachWake, coachSafety } = await import("../coachWake.js");

const NOW = "2026-11-14T17:00:00.000Z";
const steps: string[] = [];
const step = {
  run: async (name: string, fn: () => Promise<unknown>) => {
    steps.push(name);
    return fn();
  },
};
type Handler = (a: unknown) => Promise<Record<string, unknown>>;
const runWake = () =>
  (coachWake as unknown as Handler)({ event: { data: { userId: "u1" } }, step });

function world(over: { coachEnabled?: boolean; scheduled?: string[] } = {}) {
  return makeDb((op: Op) => {
    if (op.table === "users" && op.single) {
      return { data: { coach_enabled: over.coachEnabled ?? true } };
    }
    if (op.table === "users") return { data: [{ id: "u1" }, { id: "u2" }] };
    if (op.table === "coach_settings") return { data: { timezone: "America/Los_Angeles" } };
    if (op.table === "coach_reminders" && op.filters.some(([, c]) => c === "user_id")) {
      return {
        data: (over.scheduled ?? []).map((fire_at) => ({ status: "scheduled", fire_at })),
      };
    }
    if (op.table === "coach_reminders") return { data: [{ user_id: "u2" }, { user_id: "u3" }] };
    return { data: [] };
  });
}

describe("coach wake job", () => {
  beforeEach(() => {
    layer("unit");
    epic("Coach");
    feature("Coach timer");
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    for (const f of [timerSet, wake, fireDue, reviewUser, reconcile, checkIn]) f.mockReset();
    fireDue.mockResolvedValue({ sent: 1, resent: 0, expired: 0 });
    steps.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("is woken by coach/wake, one run per user at a time", () => {
    expect((coachWake as unknown as { config: unknown }).config).toMatchObject({
      id: "coach-wake",
      concurrency: [{ key: "event.data.userId", limit: 1 }],
      triggers: [{ event: "coach/wake" }],
    });
  });

  it("sends what is due, checks in, reviews, then sets the timer for the next reminder", async () => {
    db = world({ scheduled: ["2026-11-14T19:00:00Z"] });
    const out = await runWake();
    expect(fireDue).toHaveBeenCalledWith(step, "u1");
    expect(checkIn).toHaveBeenCalledWith("u1", expect.any(Date));
    expect(reviewUser).toHaveBeenCalledWith("u1", expect.any(Date));
    expect(steps).toEqual(["load", "check-in", "review", "arm"]);
    expect(timerSet).toHaveBeenCalledWith("u1", new Date("2026-11-14T19:00:00Z"));
    expect(out).toMatchObject({ sent: 1, next: "2026-11-14T19:00:00.000Z" });
  });

  it("only sends reminders for someone without the coach turned on", async () => {
    db = world({ coachEnabled: false });
    await runWake();
    expect(fireDue).toHaveBeenCalled();
    expect(checkIn).not.toHaveBeenCalled();
    expect(reviewUser).not.toHaveBeenCalled();
    expect(timerSet).toHaveBeenCalledWith("u1", new Date("2026-11-15T17:00:00Z"));
  });

  it("hourly, plans missing reminders and wakes every coach user and everyone with a reminder", async () => {
    db = world();
    reconcile.mockResolvedValue(2);
    wake.mockResolvedValue(undefined);
    const out = await (coachSafety as unknown as Handler)({ step });
    expect((coachSafety as unknown as { config: unknown }).config).toMatchObject({
      triggers: [{ cron: "0 * * * *" }],
    });
    expect(wake.mock.calls.map((c) => c[0]).sort()).toEqual(["u1", "u2", "u3"]);
    expect(out).toMatchObject({ repaired: 2, woken: 3, bundles: 0, failed: 0 });
  });
});
