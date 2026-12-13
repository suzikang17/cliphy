/**
 * The Cloudflare classes behind the jobs runner (ADR 0074). The logic lives
 * in lib/job-runners/cloudflare.ts; these only connect it to the runtime.
 */
import { DurableObject, WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { jobs } from "../lib/jobs.js";
import {
  gateLogic,
  instanceIdFor,
  runJob,
  type GateNamespaceLike,
  type GateStorage,
  type JobParams,
  type WorkflowStepLike,
} from "../lib/job-runners/cloudflare.js";

export interface JobsEnv {
  JOBS: Workflow<JobParams>;
  JOB_GATE: DurableObjectNamespace<JobGate>;
}

/** One instance per job run. */
export class JobWorkflow extends WorkflowEntrypoint<JobsEnv, JobParams> {
  async run(event: WorkflowEvent<JobParams>, step: WorkflowStep) {
    const { jobId, event: jobEvent } = event.payload;
    const job = jobs.get(jobId);
    if (!job) throw new NonRetryableError(`Unknown job: ${jobId}`);
    const result = await runJob({
      job,
      event: jobEvent,
      instanceId: event.instanceId,
      wf: step as unknown as WorkflowStepLike,
      gates: this.env.JOB_GATE as unknown as GateNamespaceLike,
      NonRetryable: NonRetryableError,
    });
    // The output must be serializable; keep what JSON keeps.
    return JSON.parse(JSON.stringify(result ?? null)) as unknown;
  }
}

/** One per concurrency key or debounce key: a slot counter, or a waiting event. */
export class JobGate extends DurableObject<JobsEnv> {
  private store(): GateStorage {
    const s = this.ctx.storage;
    return {
      get: (k) => s.get(k),
      put: (k, v) => s.put(k, v),
      delete: (k) => s.delete(k),
      setAlarm: (at) => s.setAlarm(at),
    };
  }

  acquire(holder: string, limit: number, leaseMs: number): Promise<boolean> {
    return gateLogic.acquire(this.store(), holder, limit, leaseMs);
  }

  release(holder: string): Promise<void> {
    return gateLogic.release(this.store(), holder);
  }

  debounce(params: JobParams, periodMs: number, timeoutMs: number): Promise<void> {
    return gateLogic.debounce(this.store(), params, periodMs, timeoutMs);
  }

  async alarm(): Promise<void> {
    const params = await gateLogic.takeDebounced(this.store());
    if (params) await this.env.JOBS.create({ id: instanceIdFor(params.jobId), params });
  }
}
