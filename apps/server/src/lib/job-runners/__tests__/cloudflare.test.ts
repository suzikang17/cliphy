import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { jobs, type Job } from "../../jobs.js";
import { NonRetriableError } from "../../job-errors.js";
import {
  cloudflareRunner,
  FIRST_WAIT_MS,
  gateLogic,
  instanceIdFor,
  runJob,
  type GateNamespaceLike,
  type GateStorage,
  type JobParams,
  type WorkflowStepLike,
} from "../cloudflare.js";

class NonRetryable extends Error {}

/** A Workflow step in memory: caches by name, retries like the real one, records sleeps. */
function fakeWorkflow() {
  const cache = new Map<string, unknown>();
  const sleeps: [string, number][] = [];
  const calls: string[] = [];
  const wf: WorkflowStepLike = {
    async do(name, config, fn) {
      if (cache.has(name)) return cache.get(name) as never;
      calls.push(name);
      const limit = config.retries?.limit ?? 0;
      let last: unknown;
      for (let i = 0; i <= limit; i++) {
        try {
          const v = await fn();
          cache.set(name, v);
          return v;
        } catch (err) {
          last = err;
          if (err instanceof NonRetryable) break;
        }
      }
      throw last;
    },
    async sleep(name, ms) {
      sleeps.push([name, ms]);
    },
  };
  return { wf, sleeps, calls, cache };
}

function memoryStorage(): GateStorage & { alarm?: number; data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  const s = {
    data,
    alarm: undefined as number | undefined,
    get: async <T>(k: string) => data.get(k) as T | undefined,
    put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
    delete: async (k: string) => data.delete(k),
    setAlarm: async (at: number) => {
      s.alarm = at;
    },
  };
  return s;
}

function fakeGates() {
  const stores = new Map<string, ReturnType<typeof memoryStorage>>();
  const storeFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, memoryStorage());
    return stores.get(name)!;
  };
  const gates: GateNamespaceLike = {
    getByName: (name) => ({
      acquire: (h, l, ms) => gateLogic.acquire(storeFor(name), h, l, ms),
      release: (h) => gateLogic.release(storeFor(name), h),
      debounce: (p, period, timeout) => gateLogic.debounce(storeFor(name), p, period, timeout),
    }),
  };
  return { gates, storeFor, stores };
}

const job = (over: Partial<Job["config"]>, handler: Job["handler"]): Job => ({
  id: over.id ?? "j",
  config: { id: "j", triggers: [{ event: "e" }], ...over },
  handler,
});

describe("runJob on a Workflow", () => {
  it("runs each step once and numbers repeated names", async () => {
    const { wf, calls } = fakeWorkflow();
    const j = job({}, async ({ step }) => {
      await step.run("a", async () => 1);
      for (const i of [1, 2]) await step.run("each", async () => i);
      return "ok";
    });
    const out = await runJob({
      job: j,
      event: { name: "e", data: {} },
      instanceId: "i1",
      wf,
      gates: fakeGates().gates,
      NonRetryable,
    });
    expect(out).toBe("ok");
    expect(calls).toEqual(["a", "each", "each:1"]);
  });

  it("retries a step up to the job's retries", async () => {
    const { wf } = fakeWorkflow();
    let tries = 0;
    const j = job({ retries: 2 }, async ({ step }) =>
      step.run("flaky", async () => {
        if (++tries < 3) throw new Error("again");
        return "done";
      }),
    );
    await expect(
      runJob({
        job: j,
        event: { name: "e", data: {} },
        instanceId: "i",
        wf,
        gates: fakeGates().gates,
        NonRetryable,
      }),
    ).resolves.toBe("done");
    expect(tries).toBe(3);
  });

  it("stops retrying on NonRetriableError and calls onFailure with the event", async () => {
    const { wf } = fakeWorkflow();
    let tries = 0;
    const onFailure = vi.fn();
    const j = job({ retries: 4, onFailure }, async ({ step }) =>
      step.run("x", async () => {
        tries++;
        throw new NonRetriableError("gone");
      }),
    );
    await expect(
      runJob({
        job: j,
        event: { name: "e", data: { clipId: "c" } },
        instanceId: "i",
        wf,
        gates: fakeGates().gates,
        NonRetryable,
      }),
    ).rejects.toThrow("gone");
    expect(tries).toBe(1);
    expect(onFailure.mock.calls[0][0].event.data.event.data).toEqual({ clipId: "c" });
  });

  it("maps step.sleep to a durable sleep in milliseconds", async () => {
    const { wf, sleeps } = fakeWorkflow();
    const j = job({}, async ({ step }) => step.sleep("pause", "3m"));
    await runJob({
      job: j,
      event: { name: "e", data: {} },
      instanceId: "i",
      wf,
      gates: fakeGates().gates,
      NonRetryable,
    });
    expect(sleeps).toEqual([["pause", 180_000]]);
  });

  it("waits for a concurrency slot per key and gives it back after", async () => {
    const { gates, storeFor } = fakeGates();
    const perUser = job(
      { id: "chat", concurrency: [{ key: "event.data.userId", limit: 1 }] },
      async () => "ran",
    );
    const event = { name: "e", data: { userId: "u1" } };
    // Another run holds u1's only slot.
    await gates.getByName("c:chat:u1").acquire("other", 1, 60_000);

    const { wf, sleeps } = fakeWorkflow();
    let freed = false;
    const origSleep = wf.sleep;
    wf.sleep = async (name, ms) => {
      await origSleep(name, ms);
      if (!freed) {
        freed = true;
        await gates.getByName("c:chat:u1").release("other");
      }
    };
    await expect(
      runJob({ job: perUser, event, instanceId: "mine", wf, gates, NonRetryable }),
    ).resolves.toBe("ran");
    expect(sleeps[0]).toEqual(["gate-0-wait-0", FIRST_WAIT_MS]);
    expect(storeFor("c:chat:u1").data.get("holders")).toEqual({});
  });

  it("gives the slot back when the handler fails", async () => {
    const { gates, storeFor } = fakeGates();
    const j = job({ id: "g", concurrency: 1, retries: 0 }, async () => {
      throw new Error("boom");
    });
    await expect(
      runJob({
        job: j,
        event: { name: "e", data: {} },
        instanceId: "i",
        wf: fakeWorkflow().wf,
        gates,
        NonRetryable,
      }),
    ).rejects.toThrow("boom");
    expect(storeFor("c:g:*").data.get("holders")).toEqual({});
  });
});

describe("gate logic", () => {
  it("hands out at most `limit` slots, and takes back expired leases", async () => {
    const s = memoryStorage();
    expect(await gateLogic.acquire(s, "a", 2, 1000, 0)).toBe(true);
    expect(await gateLogic.acquire(s, "b", 2, 1000, 0)).toBe(true);
    expect(await gateLogic.acquire(s, "c", 2, 1000, 500)).toBe(false);
    expect(await gateLogic.acquire(s, "a", 2, 1000, 500)).toBe(true); // a holder renews
    expect(await gateLogic.acquire(s, "c", 2, 1000, 1200)).toBe(true); // b's lease ran out
  });

  it("debounces to the latest event, capped by the timeout from the first", async () => {
    const s = memoryStorage();
    const p = (n: number): JobParams => ({ jobId: "bundle", event: { name: "e", data: { n } } });
    await gateLogic.debounce(s, p(1), 180_000, 900_000, 0);
    expect(s.alarm).toBe(180_000);
    await gateLogic.debounce(s, p(2), 180_000, 900_000, 800_000);
    expect(s.alarm).toBe(900_000); // capped: 15 min after the first
    expect((await gateLogic.takeDebounced(s))?.event.data).toEqual({ n: 2 });
    expect(await gateLogic.takeDebounced(s)).toBeUndefined();
  });
});

describe("cloudflare runner", () => {
  it("creates one instance per triggered job, with the event id as instance id", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    jobs.define({ id: "cf-a", triggers: [{ event: "cf/x" }] }, async () => {});
    const runner = cloudflareRunner({ workflow: { create }, gates: fakeGates().gates }, () =>
      jobs.all().filter((j) => j.id.startsWith("cf-")),
    );
    await runner.send([{ name: "cf/x", id: "extract-abc", data: {} }]);
    expect(create).toHaveBeenCalledWith({
      id: "cf-a-extract-abc",
      params: { jobId: "cf-a", event: { name: "cf/x", id: "extract-abc", data: {} } },
    });
  });

  it("treats an existing instance id as an event already sent", async () => {
    const create = vi.fn().mockRejectedValue(new Error("instance.already_exists"));
    jobs.define({ id: "cf-dupe", triggers: [{ event: "cf/dupe" }] }, async () => {});
    const runner = cloudflareRunner({ workflow: { create }, gates: fakeGates().gates }, () => [
      jobs.get("cf-dupe")!,
    ]);
    await expect(runner.send([{ name: "cf/dupe", id: "1", data: {} }])).resolves.toBeUndefined();
  });

  it("routes a debounced job to its gate instead of starting it", async () => {
    const create = vi.fn();
    const { gates, storeFor } = fakeGates();
    jobs.define(
      {
        id: "cf-deb",
        triggers: [{ event: "cf/deb" }],
        debounce: { key: "event.data.bundleId", period: "3m", timeout: "15m" },
      },
      async () => {},
    );
    const runner = cloudflareRunner({ workflow: { create }, gates }, () => [jobs.get("cf-deb")!]);
    await runner.send([{ name: "cf/deb", data: { bundleId: "b1" } }]);
    expect(create).not.toHaveBeenCalled();
    expect(storeFor("d:cf-deb:b1").alarm).toBeGreaterThan(Date.now());
  });

  it("starts the jobs on a cron schedule", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    jobs.define({ id: "cf-cron", triggers: [{ cron: "9 9 * * *" }] }, async () => {});
    const runner = cloudflareRunner({ workflow: { create }, gates: fakeGates().gates }, jobs.all);
    await runner.runCron("9 9 * * *");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].params.jobId).toBe("cf-cron");
  });

  it("makes instance ids Cloudflare accepts", () => {
    expect(instanceIdFor("vision-clip", "a:b/c")).toBe("vision-clip-a_b_c");
    expect(instanceIdFor("j", "x".repeat(200)).length).toBeLessThanOrEqual(100);
    expect(instanceIdFor("j")).toMatch(/^j-[0-9a-f-]{36}$/);
  });
});

describe("wrangler cron triggers", () => {
  it("list exactly the cron schedules the jobs use", () => {
    const dir = join(__dirname, "../../../functions");
    const used = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(/cron: "([^"]+)"/g))
        used.add(m[1]);
    }
    const wrangler = readFileSync(join(__dirname, "../../../../wrangler.jsonc"), "utf8");
    const block = /"crons":\s*\[([^\]]*)\]/.exec(wrangler)![1];
    const listed = new Set([...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    expect([...listed].sort()).toEqual([...used].sort());
  });
});
