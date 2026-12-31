import type { MapScope } from "@cliphy/shared";
import { jobs, NonRetriableError, type Step } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";
import {
  ACTORS,
  datasetItems,
  getRun,
  runFinished,
  startRun,
  type ApifyRun,
} from "../services/apify.js";
import {
  scopeLimit,
  tweetRows,
  tweetSearch,
  videoRows,
  type ItemRow,
  type ScrapedTranscript,
  type ScrapedTweet,
  type ScrapedVideo,
  retryableMisses,
  transcriptText,
} from "../services/map-sources.js";
import {
  applyThreads,
  readThread,
  threadCandidates,
  type Thread,
} from "../services/map-threads.js";
import { groupAccount, videoNote, type GroupInput } from "../services/map-ai.js";

/**
 * Builds one account map (ADR 0078): fetch the posts or videos at Apify,
 * read each video's transcript into a short note, then group everything
 * into ideas with Claude. Progress is written to the map's row as it goes.
 */

interface MapRow {
  id: string;
  platform: "x" | "youtube";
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
/** Notes written at once. */
const NOTE_CONCURRENCY = 8;
const POLL_EVERY = "20s";
const MAX_POLLS = 90;

async function setMap(mapId: string, patch: Record<string, unknown>) {
  const { error } = await supabase.from("account_maps").update(patch).eq("id", mapId);
  if (error) throw error;
}

/** Waits for an Apify run with durable sleeps; returns it finished. */
async function waitForRun(step: Step, label: string, run: ApifyRun): Promise<ApifyRun> {
  let current = run;
  for (let i = 0; !runFinished(current.status); i++) {
    if (i >= MAX_POLLS) throw new Error("The scraper took too long");
    await step.sleep(`${label}-wait-${i}`, POLL_EVERY);
    current = await step.run(`${label}-check-${i}`, () => getRun(run.id));
  }
  if (current.status !== "SUCCEEDED") throw new Error(`The scraper stopped: ${current.status}`);
  return current;
}

async function saveRows(mapId: string, rows: ItemRow[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("account_map_items").upsert(
      rows.slice(i, i + 500).map((r) => ({ ...r, map_id: mapId })),
      {
        onConflict: "map_id,item_id",
      },
    );
    if (error) throw error;
  }
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

export const buildMap = jobs.define(
  {
    id: "build-map",
    retries: 1,
    concurrency: { limit: 2, key: "event.data.userId" },
    triggers: [{ event: "map/build.requested" }],
    onFailure: async ({ event }) => {
      const { mapId } = event.data.event.data as { mapId: string };
      const error = event.data.error;
      await supabase
        .from("account_maps")
        .update({ status: "failed", progress: null, error: error.message || "Error" })
        .eq("id", mapId);
    },
  },
  async ({ event, step }) => {
    const { mapId } = event.data as { mapId: string; userId: string };
    const map = await step.run("load", async () => {
      const { data, error } = await supabase
        .from("account_maps")
        .select("id,platform,handle,name,url,scope,skip_replies")
        .eq("id", mapId)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new NonRetriableError("Map not found");
      return data as MapRow;
    });
    const limit = scopeLimit(map.scope);
    let usd = 0;

    // ── Fetch ──
    await step.run("fetching", () =>
      setMap(mapId, {
        status: "fetching",
        progress: map.platform === "x" ? "Finding posts" : "Finding videos",
      }),
    );

    if (map.platform === "x") {
      const started = await step.run("start-tweets", () =>
        startRun(ACTORS.tweets, {
          searchTerms: [tweetSearch(map.handle, map.scope, map.skip_replies)],
          maxItems: limit,
          sort: "Latest",
        }),
      );
      const run = await waitForRun(step, "tweets", started);
      usd += run.usd;
      const openers = await step.run("save-tweets", async () => {
        const items = await datasetItems<ScrapedTweet>(run.datasetId, limit + 200);
        const rows = tweetRows(items, map.handle, map.skip_replies).slice(0, limit);
        if (rows.length === 0) throw new NonRetriableError("No posts found for this account");
        await saveRows(mapId, rows);
        const author = items.find(
          (t) => t.author?.userName?.toLowerCase() === map.handle.toLowerCase(),
        )?.author;
        await setMap(mapId, {
          item_count: rows.length,
          cost_usd: usd,
          ...(author?.name ? { name: author.name } : {}),
          ...(author?.profilePicture
            ? { avatar_url: author.profilePicture.replace("_normal", "_400x400") }
            : {}),
        });
        return threadCandidates(
          items,
          rows.map((r) => r.item_id),
        );
      });

      // ── Threads: the posts after each opener ──
      for (let b = 0; b * THREAD_BATCH < openers.length; b++) {
        const batch = openers.slice(b * THREAD_BATCH, (b + 1) * THREAD_BATCH);
        await step.run(`threads-${b}`, async () => {
          await setMap(mapId, {
            progress: `Reading threads, ${b * THREAD_BATCH} of ${openers.length} posts`,
          });
          const threads = new Map<string, Thread | null>();
          await mapLimit(batch, THREAD_CONCURRENCY, async (id) => {
            threads.set(id, await readThread(id));
          });
          const missed = [...threads.values()].filter((t) => !t).length;
          if (missed) console.warn(`[build-map] ${missed} of ${batch.length} threads not read`);
          const ids = [...new Set([...threads].flatMap(([id, t]) => [id, ...(t?.ids ?? [])]))];
          const found: ItemRow[] = [];
          for (let i = 0; i < ids.length; i += 300) {
            const { data, error } = await supabase
              .from("account_map_items")
              .select("*")
              .eq("map_id", mapId)
              .in("item_id", ids.slice(i, i + 300));
            if (error) throw error;
            found.push(...((data ?? []) as ItemRow[]));
          }
          const { rows, parts } = applyThreads(found, threads);
          await saveRows(mapId, rows);
          for (let i = 0; i < parts.length; i += 300) {
            const { error } = await supabase
              .from("account_map_items")
              .delete()
              .eq("map_id", mapId)
              .in("item_id", parts.slice(i, i + 300));
            if (error) throw error;
          }
          const { count, error } = await supabase
            .from("account_map_items")
            .select("item_id", { count: "exact", head: true })
            .eq("map_id", mapId);
          if (error) throw error;
          if (count != null) await setMap(mapId, { item_count: count });
        });
      }
    } else {
      const started = await step.run("start-videos", () =>
        startRun(ACTORS.channelVideos, {
          startUrls: [{ url: map.url }],
          maxResults: limit,
          maxResultsShorts: 0,
          maxResultStreams: 0,
          sortVideosBy: "NEWEST",
          ...(map.scope.mode === "since" ? { oldestPostDate: map.scope.since } : {}),
        }),
      );
      const run = await waitForRun(step, "videos", started);
      usd += run.usd;
      const videoIds = await step.run("save-videos", async () => {
        const items = await datasetItems<ScrapedVideo>(run.datasetId, limit + 50);
        const { rows, duplicates } = videoRows(items);
        if (rows.length === 0) throw new NonRetriableError("No videos found for this channel");
        await saveRows(mapId, rows);
        const first = items.find((v) => v.channelName);
        await setMap(mapId, {
          item_count: rows.length,
          duplicate_count: duplicates,
          cost_usd: usd,
          ...(first?.channelName ? { name: first.channelName } : {}),
          ...(first?.channelAvatarUrl ? { avatar_url: first.channelAvatarUrl } : {}),
        });
        return rows.map((r) => r.item_id);
      });

      // ── Read: transcripts → a note per video ──
      let done = 0;
      for (let b = 0; b * TRANSCRIPT_BATCH < videoIds.length; b++) {
        const batch = videoIds.slice(b * TRANSCRIPT_BATCH, (b + 1) * TRANSCRIPT_BATCH);
        await step.run(`reading-${b}`, () =>
          setMap(mapId, {
            status: "reading",
            progress: `Watching ${done} of ${videoIds.length} videos`,
          }),
        );
        // The scraper meets YouTube's bot check now and then: misses it
        // calls temporary get one more run.
        const datasets: string[] = [];
        let pending = batch;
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
        await step.run(`notes-${b}`, async () => {
          const byId = new Map<string, string>();
          for (const id of datasets) {
            for (const t of await datasetItems<ScrapedTranscript>(id, TRANSCRIPT_BATCH * 2)) {
              const text = transcriptText(t);
              if (text && t.video_id) byId.set(t.video_id, text);
            }
          }
          const { data, error } = await supabase
            .from("account_map_items")
            .select("*")
            .eq("map_id", mapId)
            .in("item_id", batch);
          if (error) throw error;
          const rows = (data ?? []) as (ItemRow & { map_id: string })[];
          await mapLimit(rows, NOTE_CONCURRENCY, async (row) => {
            const t = byId.get(row.item_id);
            if (!t) {
              row.text = row.title ?? "";
              row.has_transcript = false;
              return;
            }
            try {
              row.text = await videoNote(row.title ?? "", t);
              row.has_transcript = true;
            } catch {
              row.text = row.title ?? "";
              row.has_transcript = false;
            }
          });
          const { error: upErr } = await supabase
            .from("account_map_items")
            .upsert(rows, { onConflict: "map_id,item_id" });
          if (upErr) throw upErr;
          await setMap(mapId, { cost_usd: usd });
        });
        done += batch.length;
      }
    }

    // ── Group ──
    await step.run("grouping", () =>
      setMap(mapId, { status: "grouping", progress: "Finding the ideas" }),
    );
    await step.run("group", async () => {
      const { data, error } = await supabase
        .from("account_map_items")
        .select("item_id,title,text,likes,views")
        .eq("map_id", mapId)
        .order("published_at", { ascending: false, nullsFirst: false });
      if (error) throw error;
      const rows = (data ?? []) as Pick<
        ItemRow,
        "item_id" | "title" | "text" | "likes" | "views"
      >[];
      const inputs: GroupInput[] = rows.map((r, i) => ({
        ref: i + 1,
        title: r.title,
        text: r.text,
        likes: r.likes,
        views: r.views,
      }));
      const { data: m } = await supabase
        .from("account_maps")
        .select("name")
        .eq("id", mapId)
        .single();
      const name =
        (m?.name as string | null) ?? (map.platform === "x" ? `@${map.handle}` : map.handle);
      const grouping = await groupAccount(name, map.platform === "x" ? "posts" : "videos", inputs);

      const idOf = (ref: number) => rows[ref - 1].item_id;
      for (const idea of grouping.ideas) {
        idea.startWith = (grouping.startRefs.get(idea.key) ?? []).map((s) => ({
          id: idOf(s.ref),
          why: s.why,
        }));
        const ids = [...grouping.assignment]
          .filter(([, k]) => k === idea.key)
          .map(([ref]) => idOf(ref));
        for (let i = 0; i < ids.length; i += 300) {
          const { error: e } = await supabase
            .from("account_map_items")
            .update({ idea_key: idea.key })
            .eq("map_id", mapId)
            .in("item_id", ids.slice(i, i + 300));
          if (e) throw e;
        }
      }
      await setMap(mapId, {
        status: "ready",
        progress: null,
        error: null,
        thesis: grouping.thesis,
        ideas: grouping.ideas,
        ready_at: new Date().toISOString(),
      });
    });
    return { mapId };
  },
);
