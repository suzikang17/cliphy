/**
 * Runs jobs in this process. For unit tests and local `pnpm dev`: no queue,
 * no dashboard. Concurrency, debounce and priority are not enforced (one
 * process, one developer); retries, finished-step skipping, `NonRetriableError`
 * and `onFailure` behave as in production.
 */
import {
  DEFAULT_RETRIES,
  durationMs,
  failureContext,
  isNonRetriable,
  jobsForCron,
  jobsForEvent,
  jobs,
  type Job,
  type JobEvent,
  type JobRunner,
  type Step,
} from "../jobs.js";

export interface InlineRunnerOptions {
  /** Await every run inside `send` (tests). Default: run in the background. */
  wait?: boolean;
  /** How `step.sleep` waits. Default: a real timer. */
  sleep?: (ms: number) => Promise<void>;
  /** Told about a run that failed for good. Default: console.error. */
  onError?: (jobId: string, err: unknown) => void;
}

export interface InlineRunner extends JobRunner {
  /** Run the jobs scheduled on this cron text, now. */
  runCron(cron: string): Promise<void>;
  /** Resolves when every background run has finished. */
  idle(): Promise<void>;
}

let runCounter = 0;

export function inlineRunner(opts: InlineRunnerOptions = {}): InlineRunner {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const onError =
    opts.onError ?? ((id: string, err: unknown) => console.error(`[job ${id}] failed`, err));
  const seen = new Set<string>();
  const pending = new Set<Promise<void>>();

  async function runJob(job: Job, event: JobEvent): Promise<void> {
    const runId = `inline-${++runCounter}`;
    const finished = new Map<string, unknown>();
    const attempts = (job.config.retries ?? DEFAULT_RETRIES) + 1;
    let lastErr: unknown;

    for (let attempt = 0; attempt < attempts; attempt++) {
      const used = new Map<string, number>();
      // Inngest gives a repeated step name a numbered suffix; do the same so a
      // loop that reuses a name still skips the right steps on a retry.
      const keyFor = (name: string) => {
        const n = used.get(name) ?? 0;
        used.set(name, n + 1);
        return n === 0 ? name : `${name}:${n}`;
      };
      const step: Step = {
        async run(name, fn) {
          const key = keyFor(name);
          if (finished.has(key)) return finished.get(key) as never;
          const value = await fn();
          finished.set(key, value);
          return value as never;
        },
        async sleep(name, duration) {
          const key = keyFor(name);
          if (finished.has(key)) return;
          await sleep(durationMs(duration));
          finished.set(key, null);
        },
      };
      try {
        await job.handler({ event, step, attempt, runId });
        return;
      } catch (err) {
        lastErr = err;
        if (isNonRetriable(err)) break;
      }
    }

    try {
      await job.config.onFailure?.(failureContext(event, lastErr));
    } finally {
      onError(job.id, lastErr);
    }
  }

  function start(job: Job, event: JobEvent): Promise<void> {
    const p = runJob(job, event).catch((err) => onError(job.id, err));
    pending.add(p);
    void p.finally(() => pending.delete(p));
    return p;
  }

  return {
    async send(events) {
      const runs: Promise<void>[] = [];
      for (const event of events) {
        for (const job of jobsForEvent(event.name, jobs.all())) {
          if (event.id) {
            const key = `${job.id}:${event.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
          }
          runs.push(start(job, event));
        }
      }
      if (opts.wait) await Promise.all(runs);
    },
    async runCron(cron) {
      const event: JobEvent = { name: "cron", data: { cron }, ts: Date.now() };
      await Promise.all(jobsForCron(cron, jobs.all()).map((job) => start(job, event)));
    },
    async idle() {
      while (pending.size) await Promise.all([...pending]);
    },
  };
}
