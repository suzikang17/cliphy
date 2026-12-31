import type { MapPlatform, MapScope } from "@cliphy/shared";
import { NonRetriableError, type Step } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";
import {
  ACTORS,
  datasetItems,
  getRun,
  runFinished,
  startRun,
  type ApifyRun,
} from "../services/apify.js";
import { videoNote } from "../services/map-ai.js";
import {
  dropUnsaved,
  heldTranscripts,
  keepTranscripts,
  linkClips,
  timedTranscript,
  transcriptsOf,
  withTranscript,
  type HeldTranscript,
} from "../services/map-clips.js";
import { retryableMisses, type ItemRow, type ScrapedTranscript } from "../services/map-sources.js";
import { REDDIT_ITEM_USD, type RedditItem } from "../services/map-reddit.js";
import { applyThreads, readThread, type Thread } from "../services/map-threads.js";

/**
 * What building a map (ADR 0078) and checking a followed creator (ADR 0083)
 * share: waiting for a scraper, storing items with their clips, reading an X
 * account's threads, and reading each video into a note.
 */

export interface MapRow {
  id: string;
  platform: MapPlatform;
  handle: string;
  name: string | null;
  url: string;
  scope: MapScope;
  skip_replies: boolean;
}

/** Transcripts per Apify run (the actor's limit). */
const TRANSCRIPT_BATCH = 100;
/** Posts whose threads one step reads, and how many at once. */
const THREAD_BATCH = 100;
const THREAD_CONCURRENCY = 6;
/** Notes written at once, and how many videos' transcripts are held for them. */
const NOTE_CONCURRENCY = 8;
const NOTE_BATCH = 20;
/** An item as the map read it: never its clip, which can change meanwhile. */
const ITEM_COLUMNS =
  "map_id,item_id,kind,url,title,text,published_at,likes,views,duration_seconds,thumbnail_url,has_transcript";
const POLL_EVERY = "20s";
const MAX_POLLS = 90;

export async function setMap(mapId: string, patch: Record<string, unknown>) {
  const { error } = await supabase.from("account_maps").update(patch).eq("id", mapId);
  if (error) throw error;
}

/** Waits for an Apify run with durable sleeps; returns it finished. */
export async function waitForRun(step: Step, label: string, run: ApifyRun): Promise<ApifyRun> {
  let current = run;
  for (let i = 0; !runFinished(current.status); i++) {
    if (i >= MAX_POLLS) throw new Error("The scraper took too long");
    await step.sleep(`${label}-wait-${i}`, POLL_EVERY);
    current = await step.run(`${label}-check-${i}`, () => getRun(run.id));
  }
  if (current.status !== "SUCCEEDED") throw new Error(`The scraper stopped: ${current.status}`);
  return current;
}

export async function saveRows(mapId: string, rows: ItemRow[], more: Record<string, unknown> = {}) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("account_map_items").upsert(
      rows.slice(i, i + 500).map((r) => ({ ...r, ...more, map_id: mapId })),
      {
        onConflict: "map_id,item_id",
      },
    );
    if (error) throw error;
  }
}

/** Give the map's items their clips: these ones, or every one. */
export async function linkItems(map: MapRow, only?: string[]): Promise<void> {
  const { data: account, error } = await supabase
    .from("account_maps")
    .select("user_id,name,avatar_url")
    .eq("id", map.id)
    .single();
  if (error) throw error;
  const rows: ItemRow[] = [];
  for (let from = 0; ; from += 500) {
    let read = supabase.from("account_map_items").select(ITEM_COLUMNS).eq("map_id", map.id);
    if (only) read = read.in("item_id", only);
    const { data, error: readError } = await read.order("item_id").range(from, from + 499);
    if (readError) throw readError;
    rows.push(...((data ?? []) as ItemRow[]));
    if ((data ?? []).length < 500) break;
  }
  await linkClips({ ...map, user_id: account.user_id as string }, rows, {
    name: (account.name as string | null) ?? null,
    avatarUrl: (account.avatar_url as string | null) ?? null,
  });
}

/** Item id → clip id, for these items of the map. */
async function clipIdsOf(mapId: string, itemIds: string[]): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from("account_map_items")
    .select("item_id,clip_id")
    .eq("map_id", mapId)
    .in("item_id", itemIds)
    .not("clip_id", "is", null);
  if (error) throw error;
  return new Map((data ?? []).map((r) => [r.item_id as string, r.clip_id as string]));
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

/** Puts each of these posts' threads whole on its opener; the rest of a thread is no item of its own. */
export async function readThreads(
  step: Step,
  map: MapRow,
  openers: string[],
  onBatch: (done: number) => Promise<void> = async () => {},
): Promise<void> {
  for (let b = 0; b * THREAD_BATCH < openers.length; b++) {
    const batch = openers.slice(b * THREAD_BATCH, (b + 1) * THREAD_BATCH);
    await step.run(`threads-${b}`, async () => {
      await onBatch(b * THREAD_BATCH);
      const threads = new Map<string, Thread | null>();
      await mapLimit(batch, THREAD_CONCURRENCY, async (id) => {
        threads.set(id, await readThread(id));
      });
      const missed = [...threads.values()].filter((t) => !t).length;
      if (missed) console.warn(`[map] ${missed} of ${batch.length} threads not read`);
      const ids = [...new Set([...threads].flatMap(([id, t]) => [id, ...(t?.ids ?? [])]))];
      const found: ItemRow[] = [];
      for (let i = 0; i < ids.length; i += 300) {
        const { data, error } = await supabase
          .from("account_map_items")
          .select(ITEM_COLUMNS)
          .eq("map_id", map.id)
          .in("item_id", ids.slice(i, i + 300));
        if (error) throw error;
        found.push(...((data ?? []) as ItemRow[]));
      }
      const { rows, parts } = applyThreads(found, threads);
      await saveRows(map.id, rows);
      for (let i = 0; i < parts.length; i += 300) {
        const { data: gone, error } = await supabase
          .from("account_map_items")
          .delete()
          .eq("map_id", map.id)
          .in("item_id", parts.slice(i, i + 300))
          .select("clip_id");
        if (error) throw error;
        await dropUnsaved((gone ?? []).flatMap((r) => (r.clip_id as string | null) ?? []));
      }
      const { count, error } = await supabase
        .from("account_map_items")
        .select("item_id", { count: "exact", head: true })
        .eq("map_id", map.id);
      if (error) throw error;
      if (count != null) await setMap(map.id, { item_count: count });
    });
  }
}

/** Reads these videos' transcripts, each into a note on its item. Returns what it cost. */
export async function readVideos(
  step: Step,
  map: MapRow,
  videoIds: string[],
  onBatch: (done: number) => Promise<void> = async () => {},
): Promise<number> {
  let done = 0;
  let usd = 0;
  for (let b = 0; b * TRANSCRIPT_BATCH < videoIds.length; b++) {
    const batch = videoIds.slice(b * TRANSCRIPT_BATCH, (b + 1) * TRANSCRIPT_BATCH);
    await step.run(`reading-${b}`, () => onBatch(done));
    // A transcript is fetched once: her own clip's first, then any clip's of
    // the same video. Only the rest are asked for.
    const toFetch = await step.run(`held-${b}`, async () => {
      const clipIds = await clipIdsOf(map.id, batch);
      const has = await withTranscript([...clipIds.values()]);
      const without = batch.filter((id) => !has.has(clipIds.get(id) ?? ""));
      const held = await heldTranscripts(without);
      await keepTranscripts(clipIds, held);
      return without.filter((id) => !held.has(id));
    });
    // The scraper meets YouTube's bot check now and then: misses it
    // calls temporary get one more run.
    const datasets: string[] = [];
    let pending = toFetch;
    for (let attempt = 0; attempt < 2 && pending.length > 0; attempt++) {
      const tag = attempt === 0 ? `${b}` : `${b}-retry`;
      const ids = pending;
      const started = await step.run(`start-transcripts-${tag}`, () =>
        startRun(ACTORS.transcripts, {
          youtube_url: ids.map((id) => `https://www.youtube.com/watch?v=${id}`),
          languages: ["en"],
          include_metadata: false,
        }),
      );
      const run = await waitForRun(step, `transcripts-${tag}`, started);
      usd += run.usd;
      datasets.push(run.datasetId);
      if (attempt === 0) {
        pending = await step.run(`missing-${b}`, async () =>
          retryableMisses(
            ids,
            await datasetItems<ScrapedTranscript>(run.datasetId, TRANSCRIPT_BATCH * 2),
          ),
        );
      }
    }
    // Stored before any note is written, so a failed note loses none.
    await step.run(`keep-${b}`, async () => {
      const clipIds = await clipIdsOf(map.id, batch);
      for (const id of datasets) {
        const found = new Map<string, HeldTranscript>();
        for (const t of await datasetItems<ScrapedTranscript>(id, TRANSCRIPT_BATCH * 2)) {
          const text = timedTranscript(t);
          if (text && t.video_id) found.set(t.video_id, { text, language: "en" });
        }
        await keepTranscripts(clipIds, found);
      }
    });
    await step.run(`notes-${b}`, async () => {
      const clipIds = await clipIdsOf(map.id, batch);
      const { data, error } = await supabase
        .from("account_map_items")
        .select(ITEM_COLUMNS)
        .eq("map_id", map.id)
        .in("item_id", batch);
      if (error) throw error;
      const rows = (data ?? []) as (ItemRow & { map_id: string })[];
      for (let i = 0; i < rows.length; i += NOTE_BATCH) {
        const some = rows.slice(i, i + NOTE_BATCH);
        const texts = await transcriptsOf(some.flatMap((r) => clipIds.get(r.item_id) ?? []));
        await mapLimit(some, NOTE_CONCURRENCY, async (row) => {
          const t = texts.get(clipIds.get(row.item_id) ?? "");
          row.text = row.title ?? "";
          row.has_transcript = false;
          if (!t) return;
          try {
            row.text = await videoNote(row.title ?? "", t);
            row.has_transcript = true;
          } catch {
            // The title stands in; the transcript is on the clip.
          }
        });
      }
      const { error: upErr } = await supabase
        .from("account_map_items")
        .upsert(rows, { onConflict: "map_id,item_id" });
      if (upErr) throw upErr;
    });
    done += batch.length;
  }
  return usd;
}

/** What a Reddit user wrote, newest first. Reddit says "unavailable" now and then: asked once more. */
export async function readRedditUser(
  step: Step,
  handle: string,
  contentType: "overview" | "posts" | "comments",
  limit: number,
): Promise<{ datasetId: string; found: number; usd: number } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tag = `${contentType}-${limit}${attempt ? "-again" : ""}`;
    const started = await step.run(`start-${tag}`, () =>
      startRun(ACTORS.redditUser, {
        username: handle,
        contentType,
        sort: "new",
        maxItemsPerUser: limit,
      }),
    );
    const run = await waitForRun(step, tag, started);
    const answer = await step.run(`answer-${tag}`, async () => {
      const items = await datasetItems<RedditItem>(run.datasetId, limit + 10);
      return { status: items[0]?._status, found: items.filter((i) => i.name).length };
    });
    if (answer.status === "not_found") throw new NonRetriableError("Reddit has no such user");
    if (answer.status !== "unavailable") {
      const usd = Math.max(run.usd, answer.found * REDDIT_ITEM_USD);
      return { datasetId: run.datasetId, found: answer.found, usd };
    }
  }
  return null;
}
