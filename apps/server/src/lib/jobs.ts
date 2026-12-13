/**
 * Background jobs, independent of what runs them (ADR 0074).
 *
 * Job code depends only on this module: `jobs.define(config, handler)` to
 * declare a job, `jobs.send(event)` to start the jobs an event triggers, and
 * the `step` it is handed (`step.run`, `step.sleep`). A runner decides where
 * that happens:
 *
 * - `inline`  — in this process: unit tests and local `pnpm dev`.
 * - `inngest` — Inngest, until the move to Cloudflare is cut over.
 * - Cloudflare Workflows — production after the move.
 *
 * The config keeps the shape the jobs were written in (Inngest's), so moving
 * them meant changing an import, not their code.
 */
import { NonRetriableError } from "./job-errors.js";

/** Data on an event. Loose on purpose: each job casts its own. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EventData = any;

export interface JobEvent<D extends EventData = EventData> {
  name: string;
  data: D;
  /** Same id, same event: a second send with it starts nothing. */
  id?: string;
  ts?: number;
}

/** @deprecated name kept for the jobs written against Inngest. */
export type EventPayload = JobEvent;

export { NonRetriableError };

/** "30s", "3m", "1h", "2d", or milliseconds. */
export type Duration = string | number;

export interface Step {
  /** Run once: a retry of the job skips steps that already finished. */
  run<T>(name: string, fn: () => T | Promise<T>): Promise<Awaited<T>>;
  sleep(name: string, duration: Duration): Promise<void>;
}

export type Trigger = { event: string } | { cron: string };

export interface ConcurrencyRule {
  limit: number;
  /** An expression over the event, e.g. "event.data.userId". No key: across all runs. */
  key?: string;
}

export interface FailureContext {
  event: {
    name: "job/failed";
    data: { event: JobEvent; error: { name: string; message: string } };
  };
  error: Error;
}

export interface JobConfig {
  id: string;
  triggers: readonly Trigger[];
  /** Retries after the first try. Default 4. */
  retries?: number;
  concurrency?: number | ConcurrencyRule | readonly ConcurrencyRule[];
  /** Wait until no event with the same key arrived for `period`; run at most `timeout` after the first. */
  debounce?: { key?: string; period: Duration; timeout?: Duration };
  /** Lower runs later. Best effort; a runner may ignore it. */
  priority?: { run: string };
  timeouts?: { start?: Duration; finish?: Duration };
  onFailure?: (ctx: FailureContext) => unknown;
}

export interface JobContext {
  event: JobEvent;
  step: Step;
  /** 0 on the first try. */
  attempt: number;
  runId: string;
}

export type JobHandler = (ctx: JobContext) => unknown;

export interface Job {
  id: string;
  config: JobConfig;
  handler: JobHandler;
}

export interface JobRunner {
  send(events: JobEvent[]): Promise<void>;
}

export const DEFAULT_RETRIES = 4;

const registry = new Map<string, Job>();
let runner: JobRunner | null = null;

/** Declare a job. Ids are unique; defining one again replaces it. */
function define(config: JobConfig, handler: JobHandler): Job {
  const job: Job = { id: config.id, config, handler };
  registry.set(config.id, job);
  return job;
}

async function send(events: JobEvent | JobEvent[]): Promise<void> {
  const list = Array.isArray(events) ? events : [events];
  if (list.length === 0) return;
  if (!runner) throw new Error("No job runner set: call setJobRunner() at startup");
  await runner.send(list);
}

export const jobs = {
  define,
  send,
  /** Every job declared so far. */
  all: (): Job[] => [...registry.values()],
  get: (id: string): Job | undefined => registry.get(id),
};

export function setJobRunner(next: JobRunner): void {
  runner = next;
}

/** The jobs an event starts. */
export function jobsForEvent(name: string, all: Job[] = jobs.all()): Job[] {
  return all.filter((j) => j.config.triggers.some((t) => "event" in t && t.event === name));
}

/** The jobs a cron schedule starts, matched on the schedule's exact text. */
export function jobsForCron(cron: string, all: Job[] = jobs.all()): Job[] {
  return all.filter((j) => j.config.triggers.some((t) => "cron" in t && t.cron === cron));
}

export function durationMs(d: Duration): number {
  if (typeof d === "number") return d;
  const m = /^(\d+)(ms|s|m|h|d)$/.exec(d.trim());
  if (!m) throw new Error(`Bad duration: ${d}`);
  const n = Number(m[1]);
  const unit = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as "ms"];
  return n * unit;
}

/**
 * Read a key expression ("event.data.userId") against an event. Only plain
 * property paths are supported, which is all the jobs use.
 */
export function evalKey(expr: string, event: JobEvent): string {
  const path = expr.trim().split(".");
  if (path[0] !== "event") throw new Error(`Unsupported key expression: ${expr}`);
  let v: unknown = event;
  for (const p of path.slice(1)) v = (v as Record<string, unknown> | undefined)?.[p];
  return String(v);
}

/** The context `onFailure` receives, in the shape the jobs read. */
export function failureContext(event: JobEvent, error: unknown): FailureContext {
  const err = error instanceof Error ? error : new Error(String(error));
  return {
    event: {
      name: "job/failed",
      data: { event, error: { name: err.name, message: err.message } },
    },
    error: err,
  };
}

export function isNonRetriable(err: unknown): boolean {
  return err instanceof NonRetriableError || (err as Error | null)?.name === "NonRetriableError";
}
