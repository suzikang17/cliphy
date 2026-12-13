import { describe, expect, it, vi } from "vitest";
import { jobs, setJobRunner, durationMs, evalKey, jobsForCron } from "../../jobs.js";
import { NonRetriableError } from "../../job-errors.js";
import { inlineRunner } from "../inline.js";

const quiet = () => {};

describe("inline job runner", () => {
  it("starts every job an event triggers, with the event", async () => {
    const seen: unknown[] = [];
    jobs.define({ id: "t-a", triggers: [{ event: "t/one" }] }, async ({ event }) => {
      seen.push(["a", event.data]);
    });
    jobs.define({ id: "t-b", triggers: [{ event: "t/one" }, { event: "t/other" }] }, async () => {
      seen.push(["b"]);
    });
    setJobRunner(inlineRunner({ wait: true, onError: quiet }));
    await jobs.send({ name: "t/one", data: { x: 1 } });
    expect(seen).toEqual([["a", { x: 1 }], ["b"]]);
  });

  it("starts nothing for a second event with the same id", async () => {
    const run = vi.fn();
    jobs.define({ id: "t-dedupe", triggers: [{ event: "t/dedupe" }] }, run);
    setJobRunner(inlineRunner({ wait: true, onError: quiet }));
    await jobs.send({ name: "t/dedupe", id: "same", data: {} });
    await jobs.send({ name: "t/dedupe", id: "same", data: {} });
    await jobs.send({ name: "t/dedupe", data: {} });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("retries a failed run and skips the steps that already finished", async () => {
    const first = vi.fn(async () => "done");
    let tries = 0;
    jobs.define(
      { id: "t-retry", retries: 2, triggers: [{ event: "t/retry" }] },
      async ({ step, attempt }) => {
        const a = await step.run("first", first);
        expect(a).toBe("done");
        await step.run("second", async () => {
          tries++;
          if (attempt < 2) throw new Error("flaky");
        });
      },
    );
    setJobRunner(inlineRunner({ wait: true, onError: quiet }));
    await jobs.send({ name: "t/retry", data: {} });
    expect(first).toHaveBeenCalledTimes(1);
    expect(tries).toBe(3);
  });

  it("numbers repeated step names so a retry skips the right ones", async () => {
    const calls: number[] = [];
    let attempts = 0;
    jobs.define(
      { id: "t-names", retries: 1, triggers: [{ event: "t/names" }] },
      async ({ step }) => {
        attempts++;
        for (const i of [1, 2]) await step.run("each", async () => calls.push(i));
        if (attempts === 1) throw new Error("again");
      },
    );
    setJobRunner(inlineRunner({ wait: true, onError: quiet }));
    await jobs.send({ name: "t/names", data: {} });
    expect(calls).toEqual([1, 2]);
  });

  it("stops at NonRetriableError and hands onFailure the original event and error", async () => {
    const handler = vi.fn(async () => {
      throw new NonRetriableError("gone for good");
    });
    const onFailure = vi.fn();
    const onError = vi.fn();
    jobs.define({ id: "t-fail", retries: 3, triggers: [{ event: "t/fail" }], onFailure }, handler);
    setJobRunner(inlineRunner({ wait: true, onError }));
    await jobs.send({ name: "t/fail", data: { clipId: "c1" } });
    expect(handler).toHaveBeenCalledTimes(1);
    const ctx = onFailure.mock.calls[0][0];
    expect(ctx.event.data.event.data).toEqual({ clipId: "c1" });
    expect(ctx.event.data.error.message).toBe("gone for good");
    expect(onError).toHaveBeenCalledWith("t-fail", expect.any(Error));
  });

  it("calls onFailure after the last retry", async () => {
    const handler = vi.fn(async () => {
      throw new Error("nope");
    });
    const onFailure = vi.fn();
    jobs.define(
      { id: "t-exhaust", retries: 2, triggers: [{ event: "t/exhaust" }], onFailure },
      handler,
    );
    setJobRunner(inlineRunner({ wait: true, onError: quiet }));
    await jobs.send({ name: "t/exhaust", data: {} });
    expect(handler).toHaveBeenCalledTimes(3);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it("sleeps through the runner's clock", async () => {
    const sleep = vi.fn(async () => {});
    jobs.define({ id: "t-sleep", triggers: [{ event: "t/sleep" }] }, async ({ step }) => {
      await step.sleep("wait", "3m");
    });
    setJobRunner(inlineRunner({ wait: true, sleep, onError: quiet }));
    await jobs.send({ name: "t/sleep", data: {} });
    expect(sleep).toHaveBeenCalledWith(180_000);
  });

  it("runs the jobs on a cron schedule, matched on its text", async () => {
    const run = vi.fn();
    jobs.define({ id: "t-cron", triggers: [{ cron: "7 7 * * *" }] }, run);
    const runner = inlineRunner({ onError: quiet });
    setJobRunner(runner);
    await runner.runCron("7 7 * * *");
    await runner.runCron("8 8 * * *");
    expect(run).toHaveBeenCalledTimes(1);
    expect(jobsForCron("7 7 * * *").map((j) => j.id)).toEqual(["t-cron"]);
  });

  it("runs in the background unless told to wait", async () => {
    let done = false;
    jobs.define({ id: "t-bg", triggers: [{ event: "t/bg" }] }, async () => {
      await new Promise((r) => setTimeout(r, 5));
      done = true;
    });
    const runner = inlineRunner({ onError: quiet });
    setJobRunner(runner);
    await jobs.send({ name: "t/bg", data: {} });
    expect(done).toBe(false);
    await runner.idle();
    expect(done).toBe(true);
  });
});

describe("job helpers", () => {
  it("reads durations", () => {
    expect(durationMs("30s")).toBe(30_000);
    expect(durationMs("3m")).toBe(180_000);
    expect(durationMs("2h")).toBe(7_200_000);
    expect(durationMs(5)).toBe(5);
    expect(() => durationMs("soon")).toThrow();
  });

  it("reads key expressions against an event", () => {
    expect(evalKey("event.data.userId", { name: "x", data: { userId: "u1" } })).toBe("u1");
    expect(() => evalKey("data.userId", { name: "x", data: {} })).toThrow();
  });
});
