/**
 * Runs jobs on Cloudflare (ADR 0074): every run is one instance of a single
 * Workflow, `JobWorkflow` (src/worker/jobs.ts), which looks the job up by id.
 *
 * What Workflows do not have, this adds with a Durable Object, `JobGate`,
 * one per key:
 *
 * - concurrency — a lease-based semaphore: a run takes a slot before its
 *   handler starts (waiting with durable sleeps when none is free) and gives
 *   it back when it ends. A lease runs out on its own, so a run that died
 *   cannot hold a slot for ever.
 * - debounce — the gate keeps the latest event and an alarm; the run starts
 *   when no event arrived for `period`, at most `timeout` after the first.
 * - priority is ignored.
 *
 * Kept free of Cloudflare's types so it can be unit tested in Node; the
 * Worker passes in the real bindings.
 */
import {
  DEFAULT_RETRIES,
  durationMs,
  evalKey,
  failureContext,
  isNonRetriable,
  jobsForCron,
  jobsForEvent,
  type ConcurrencyRule,
  type Job,
  type JobEvent,
  type JobRunner,
  type Step,
} from "../jobs.js";

/** What a JobWorkflow instance is created with. */
export interface JobParams {
  jobId: string;
  event: JobEvent;
}

/** The parts of Cloudflare's `WorkflowStep` used here. */
export interface WorkflowStepLike {
  do<T>(name: string, config: StepConfig, fn: () => Promise<T>): Promise<T>;
  sleep(name: string, duration: number): Promise<void>;
}

export interface StepConfig {
  retries?: {
    limit: number;
    delay: string | number;
    backoff?: "constant" | "linear" | "exponential";
  };
}

/** The parts of a Workflow binding used here. */
export interface WorkflowBindingLike {
  create(options: { id?: string; params: JobParams }): Promise<unknown>;
}

/** The JobGate Durable Object's methods, as called over RPC. */
export interface GateStub {
  acquire(holder: string, limit: number, leaseMs: number): Promise<boolean>;
  release(holder: string): Promise<void>;
  debounce(params: JobParams, periodMs: number, timeoutMs: number): Promise<void>;
}

export interface GateNamespaceLike {
  getByName(name: string): GateStub;
}

export interface CloudflareDeps {
  workflow: WorkflowBindingLike;
  gates: GateNamespaceLike;
}

/** How long a run holds a concurrency slot unless it gives it back first. */
export const LEASE_MS = 30 * 60_000;
/** Waits between tries for a slot: doubling from 10 s, at most 2 min. */
export const FIRST_WAIT_MS = 10_000;
export const MAX_WAIT_MS = 120_000;
const STEP_RETRY_DELAY = "10 seconds";

/** Workflow instance ids: letters, digits, `-` and `_`, at most 100 characters. */
export function instanceIdFor(jobId: string, eventId?: string): string {
  const raw = eventId ? `${jobId}-${eventId}` : `${jobId}-${crypto.randomUUID()}`;
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, "_");
  return safe.length <= 100 ? safe : `${safe.slice(0, 63)}-${hash(safe)}`;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** A create that names an instance that already exists: the event was sent before. */
function isDuplicate(err: unknown): boolean {
  return /already[ _.-]?exists|duplicate/i.test(err instanceof Error ? err.message : String(err));
}

export function concurrencyRules(job: Job): ConcurrencyRule[] {
  const c = job.config.concurrency;
  if (c === undefined) return [];
  if (typeof c === "number") return [{ limit: c }];
  return Array.isArray(c) ? [...c] : [c as ConcurrencyRule];
}

export function gateName(kind: "c" | "d", job: Job, key: string | undefined, event: JobEvent) {
  return `${kind}:${job.id}:${key ? evalKey(key, event) : "*"}`;
}

export interface CloudflareRunner extends JobRunner {
  /** Start the jobs on this cron schedule (from the Worker's `scheduled`). */
  runCron(cron: string, all?: Job[]): Promise<void>;
  /** Create the Workflow instance for one job and event (used by the debounce alarm too). */
  start(params: JobParams, instanceId?: string): Promise<void>;
}

export function cloudflareRunner(deps: CloudflareDeps, all: () => Job[]): CloudflareRunner {
  async function start(params: JobParams, instanceId?: string) {
    try {
      await deps.workflow.create({ id: instanceId ?? instanceIdFor(params.jobId), params });
    } catch (err) {
      if (!isDuplicate(err)) throw err;
    }
  }

  async function dispatch(job: Job, event: JobEvent) {
    const params = { jobId: job.id, event };
    const d = job.config.debounce;
    if (d) {
      const periodMs = durationMs(d.period);
      const timeoutMs = d.timeout ? durationMs(d.timeout) : Number.MAX_SAFE_INTEGER;
      await deps.gates
        .getByName(gateName("d", job, d.key, event))
        .debounce(params, periodMs, timeoutMs);
      return;
    }
    await start(params, instanceIdFor(job.id, event.id));
  }

  return {
    start,
    async send(events) {
      for (const event of events) {
        for (const job of jobsForEvent(event.name, all())) await dispatch(job, event);
      }
    },
    async runCron(cron, jobsList = all()) {
      const event: JobEvent = { name: "cron", data: { cron }, ts: Date.now() };
      for (const job of jobsForCron(cron, jobsList)) await start({ jobId: job.id, event });
    },
  };
}

/**
 * The body of one JobWorkflow instance: take the job's concurrency slots,
 * run its handler with `step` mapped onto Workflow steps, call `onFailure`
 * if it fails, give the slots back.
 */
export async function runJob(opts: {
  job: Job;
  event: JobEvent;
  instanceId: string;
  wf: WorkflowStepLike;
  gates: GateNamespaceLike;
  /** Cloudflare's NonRetryableError: stops a step's retries. */
  NonRetryable: new (message: string) => Error;
}): Promise<unknown> {
  const { job, event, instanceId, wf, gates, NonRetryable } = opts;
  const retries = job.config.retries ?? DEFAULT_RETRIES;
  const stepConfig: StepConfig = {
    retries: { limit: retries, delay: STEP_RETRY_DELAY, backoff: "exponential" },
  };

  // A Workflow caches steps by name, so a repeated name would return the
  // first one's result. Number repeats, as Inngest does. The count restarts
  // on every replay, so it is the same each time.
  const used = new Map<string, number>();
  const keyFor = (name: string) => {
    const n = used.get(name) ?? 0;
    used.set(name, n + 1);
    return n === 0 ? name : `${name}:${n}`;
  };

  const step: Step = {
    run: (name, fn) =>
      wf.do(keyFor(name), stepConfig, async () => {
        try {
          return (await fn()) as never;
        } catch (err) {
          if (isNonRetriable(err)) throw new NonRetryable((err as Error).message);
          throw err;
        }
      }),
    sleep: (name, duration) => wf.sleep(keyFor(name), durationMs(duration)),
  };

  const held: { name: string; i: number }[] = [];
  const once: StepConfig = { retries: { limit: 3, delay: "2 seconds" } };
  try {
    for (const [i, rule] of concurrencyRules(job).entries()) {
      const name = gateName("c", job, rule.key, event);
      const gate = gates.getByName(name);
      let wait = FIRST_WAIT_MS;
      for (let n = 0; ; n++) {
        const ok = await wf.do(`gate-${i}-take-${n}`, once, () =>
          gate.acquire(instanceId, rule.limit, LEASE_MS),
        );
        if (ok) break;
        await wf.sleep(`gate-${i}-wait-${n}`, wait);
        wait = Math.min(wait * 2, MAX_WAIT_MS);
      }
      held.push({ name, i });
    }

    try {
      return await job.handler({ event, step, attempt: 0, runId: instanceId });
    } catch (err) {
      if (job.config.onFailure) {
        await wf.do("on-failure", once, async () => {
          await job.config.onFailure!(failureContext(event, err));
          return null;
        });
      }
      throw err;
    }
  } finally {
    for (const { name, i } of held) {
      await wf.do(`gate-${i}-give-back`, once, async () => {
        await gates.getByName(name).release(instanceId);
        return null;
      });
    }
  }
}

/**
 * The JobGate's logic over a plain key-value store, so it can be tested
 * without a Durable Object. Each gate is one object; Cloudflare runs one
 * call at a time per object, which makes these read-modify-writes safe.
 */
export interface GateStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<unknown>;
  setAlarm(at: number): Promise<void>;
}

export const gateLogic = {
  async acquire(s: GateStorage, holder: string, limit: number, leaseMs: number, now = Date.now()) {
    const holders = (await s.get<Record<string, number>>("holders")) ?? {};
    for (const [h, until] of Object.entries(holders)) if (until <= now) delete holders[h];
    const ok = holder in holders || Object.keys(holders).length < limit;
    if (ok) holders[holder] = now + leaseMs;
    await s.put("holders", holders);
    return ok;
  },
  async release(s: GateStorage, holder: string) {
    const holders = (await s.get<Record<string, number>>("holders")) ?? {};
    delete holders[holder];
    await s.put("holders", holders);
  },
  async debounce(
    s: GateStorage,
    params: JobParams,
    periodMs: number,
    timeoutMs: number,
    now = Date.now(),
  ) {
    const first = (await s.get<number>("first")) ?? now;
    await s.put("first", first);
    await s.put("params", params);
    await s.setAlarm(Math.min(now + periodMs, first + timeoutMs));
  },
  /** When the debounce alarm rings: the latest event, cleared for the next round. */
  async takeDebounced(s: GateStorage): Promise<JobParams | undefined> {
    const params = await s.get<JobParams>("params");
    await s.delete("params");
    await s.delete("first");
    return params;
  },
};
