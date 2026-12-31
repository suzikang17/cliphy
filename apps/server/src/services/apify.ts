/**
 * Apify (ADR 0078): runs a scraper ("actor") and reads what it found.
 * Runs are started, then checked, so a long run never holds a request open:
 * the job that starts one sleeps between checks.
 */

const API = "https://api.apify.com/v2";

export const ACTORS = {
  tweets: "apidojo~tweet-scraper",
  channelVideos: "streamers~youtube-channel-scraper",
  transcripts: "johnvc~YoutubeTranscripts",
  redditThread: "clearpath~reddit-post-comments-bulk-scraper",
  redditUser: "clearpath~reddit-user-content-scraper",
  redditProfile: "clearpath~reddit-profile-scraper",
} as const;

export type RunStatus =
  | "READY"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "ABORTING"
  | "ABORTED"
  | "TIMING-OUT"
  | "TIMED-OUT";

export interface ApifyRun {
  id: string;
  datasetId: string;
  status: RunStatus;
  /** What the run has cost so far, in dollars. */
  usd: number;
}

export function apifyConfigured(): boolean {
  return Boolean(process.env.APIFY_TOKEN);
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.APIFY_TOKEN}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`Apify ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

interface RunData {
  id: string;
  defaultDatasetId: string;
  status: RunStatus;
  usageTotalUsd?: number;
}

const toRun = (d: RunData): ApifyRun => ({
  id: d.id,
  datasetId: d.defaultDatasetId,
  status: d.status,
  usd: d.usageTotalUsd ?? 0,
});

export async function startRun(
  actor: string,
  input: unknown,
  timeoutSecs = 1800,
): Promise<ApifyRun> {
  const { data } = await call<{ data: RunData }>(`/acts/${actor}/runs?timeout=${timeoutSecs}`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return toRun(data);
}

export async function getRun(runId: string): Promise<ApifyRun> {
  const { data } = await call<{ data: RunData }>(`/actor-runs/${runId}`);
  return toRun(data);
}

/** The run once it finishes, or as it stands after `secs` (60 at most). */
export async function waitRun(runId: string, secs: number): Promise<ApifyRun> {
  const { data } = await call<{ data: RunData }>(`/actor-runs/${runId}?waitForFinish=${secs}`);
  return toRun(data);
}

export function runFinished(status: RunStatus): boolean {
  return !["READY", "RUNNING", "ABORTING", "TIMING-OUT"].includes(status);
}

/** Every item a run found, read a page at a time. */
export async function datasetItems<T>(datasetId: string, max = 5000): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let offset = 0; offset < max; offset += page) {
    const items = await call<T[]>(
      `/datasets/${datasetId}/items?clean=true&offset=${offset}&limit=${Math.min(page, max - offset)}`,
    );
    out.push(...items);
    if (items.length < page) break;
  }
  return out;
}
