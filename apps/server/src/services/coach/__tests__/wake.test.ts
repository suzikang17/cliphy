import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { nextWake, type WakeInput } from "../wake.js";

// Saturday 14 Nov 2026, 09:00 in Los Angeles (UTC-8).
const NOW = new Date("2026-11-14T17:00:00Z");
const input = (over: Partial<WakeInput> = {}): WakeInput => ({
  timezone: "America/Los_Angeles",
  quietStart: "21:00",
  quietEnd: "08:00",
  reviewDow: 0,
  reviewTime: "18:00",
  work: null,
  coachEnabled: false,
  scheduled: [],
  awaiting: [],
  ...over,
});
const wake = (over: Partial<WakeInput> = {}, now = NOW) => nextWake(input(over), now).toISOString();

describe("coach next wake", () => {
  beforeEach(() => {
    layer("unit");
    epic("Coach");
    feature("Coach timer");
  });

  it("wakes for the earliest planned reminder", () => {
    expect(wake({ scheduled: ["2026-11-14T20:00:00Z", "2026-11-14T18:00:00Z"] })).toBe(
      "2026-11-14T18:00:00.000Z",
    );
  });

  it("checks back within a day even when nothing is planned", () => {
    expect(wake()).toBe("2026-11-15T17:00:00.000Z");
  });

  it("never wakes sooner than a minute from now, so a stuck reminder cannot spin", () => {
    expect(wake({ scheduled: ["2026-11-14T16:00:00Z"] })).toBe("2026-11-14T17:01:00.000Z");
  });

  it("wakes two hours after a reminder was sent, to re-send it if still unanswered", () => {
    expect(wake({ awaiting: ["2026-11-14T16:30:00Z"] })).toBe("2026-11-14T18:30:00.000Z");
  });

  it("holds a re-send that would land in quiet hours until they end", () => {
    // Sent 20:00 Friday local; two hours later is 22:00, inside quiet hours.
    expect(wake({ awaiting: ["2026-11-14T04:00:00Z"] })).toBe("2026-11-14T17:01:00.000Z");
    const friday8pm = new Date("2026-11-14T04:30:00Z");
    expect(wake({ awaiting: ["2026-11-14T04:00:00Z"] }, friday8pm)).toBe(
      "2026-11-14T16:00:00.000Z",
    );
  });

  it("looks for a check-in every 15 minutes inside working hours", () => {
    const monday10am = new Date("2026-11-16T18:00:00Z");
    const work = { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
    expect(wake({ coachEnabled: true, work }, monday10am)).toBe("2026-11-16T18:15:00.000Z");
  });

  it("on a day off, sleeps until the weekly review or the next working morning", () => {
    const work = { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
    const sunday9am = new Date("2026-11-15T17:00:00Z");
    // Sunday 18:00 local comes before Monday 09:00.
    expect(wake({ coachEnabled: true, work }, sunday9am)).toBe("2026-11-16T02:00:00.000Z");
    expect(wake({ coachEnabled: true, work, reviewDow: 3 }, sunday9am)).toBe(
      "2026-11-16T17:00:00.000Z",
    );
  });

  it("ignores working hours and the review for someone without the coach", () => {
    const work = { days: [6], start: "09:00", end: "17:00" };
    expect(wake({ coachEnabled: false, work, scheduled: ["2026-11-14T22:00:00Z"] })).toBe(
      "2026-11-14T22:00:00.000Z",
    );
  });
});
