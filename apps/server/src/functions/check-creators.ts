import type { MapIdea } from "@cliphy/shared";
import { jobs, type Step } from "../lib/jobs.js";
import { logger } from "../lib/logger.js";
import { supabase } from "../lib/supabase.js";
import { ACTORS, apifyConfigured, datasetItems, startRun } from "../services/apify.js";
import { asChecks, checkSince, isDue, newVideos } from "../services/creator-checks.js";
import { placeItems } from "../services/map-ai.js";
import { CHECK_FIRST, redditRows, type RedditItem } from "../services/map-reddit.js";
import {
  accountName,
  itemWords,
  tweetRows,
  tweetSearch,
  type ItemRow,
  type ScrapedTweet,
} from "../services/map-sources.js";
import { threadCandidates } from "../services/map-threads.js";
import { fetchChannelVideos, fetchVideoChannels } from "../services/youtube.js";
import {
  linkItems,
  readRedditUser,
  readThreads,
  readVideos,
  saveRows,
  setMap,
  waitForRun,
  type MapRow,
} from "./map-steps.js";

/**
 * New posts from the creators someone follows (ADR 0083). Every morning the
 * ones that are due are read again from the day before their last read, and
 * what the map doesn't hold joins it: whole threads, videos with their notes,
 * each under the idea it belongs to, and each an unsaved clip.
 */

const log = logger.child({ fn: "check-creators" });

/** The most one check reads of an account, so a check can't cost much. */
const MAX_POSTS = 50;
const MAX_VIDEOS = 10;

interface CheckedMap extends MapRow {
  user_id: string;
  followed: boolean;
  status: string;
  checked_at: string | null;
  ready_at: string | null;
  ideas: MapIdea[] | null;
  cost_usd: number | string | null;
}

// Cron: every morning, one event per followed creator that is due.
export const checkCreatorsCron = jobs.define(
  { id: "check-creators-cron", triggers: [{ cron: "0 12 * * *" }] },
  async ({ step }) => {
    const due = await step.run("due", async () => {
      const { data, error } = await supabase
        .from("account_maps")
        .select("id,user_id,checked_at,ready_at")
        .eq("followed", true)
        .eq("status", "ready");
      if (error) throw new Error(`Could not list followed creators: ${error.message}`);
      const maps = (data ?? []) as Pick<CheckedMap, "id" | "user_id" | "checked_at" | "ready_at">[];
      if (maps.length === 0) return [];
      const people = [...new Set(maps.map((m) => m.user_id))];
      const [pro, settings] = await Promise.all([
        supabase.from("users").select("id").in("id", people).eq("plan", "pro"),
        supabase.from("user_settings").select("user_id,creator_checks").in("user_id", people),
      ]);
      if (pro.error || settings.error) throw new Error("Could not read who follows them");
      const onPro = new Set((pro.data ?? []).map((u) => u.id as string));
      const checks = new Map(
        (settings.data ?? []).map((s) => [s.user_id as string, asChecks(s.creator_checks)]),
      );
      return maps
        .filter(
          (m) =>
            onPro.has(m.user_id) &&
            isDue(checks.get(m.user_id) ?? "daily", m.checked_at ?? m.ready_at),
        )
        .map((m) => ({ mapId: m.id, userId: m.user_id }));
    });
    if (due.length > 0) {
      await step.run("send", () =>
        jobs.send(due.map((data) => ({ name: "creator/check.requested" as const, data }))),
      );
    }
    log.info("Dispatched creator checks", { count: due.length });
    return { dispatched: due.length };
  },
);

export const checkCreator = jobs.define(
  {
    id: "check-creator",
    retries: 1,
    // One at a time each: two checks of one creator would find the same posts.
    concurrency: { limit: 1, key: "event.data.userId" },
    triggers: [{ event: "creator/check.requested" }],
  },
  async ({ event, step }) => {
    const { mapId } = event.data as { mapId: string; userId: string };
    const map = await step.run("load", async () => {
      const { data, error } = await supabase
        .from("account_maps")
        .select(
          "id,user_id,platform,handle,name,url,scope,skip_replies,followed,status,checked_at,ready_at,ideas,cost_usd",
        )
        .eq("id", mapId)
        .maybeSingle();
      if (error) throw error;
      return data as CheckedMap | null;
    });
    if (!map?.followed || map.status !== "ready") return { mapId, found: 0 };
    const startedAt = await step.run("now", async () => new Date().toISOString());

    const read = { x: newPosts, youtube: newUploads, reddit: newOnReddit }[map.platform];
    const { ids, usd } = await read(step, map, startedAt);

    if (ids.length === 0) {
      await step.run("looked", () => setMap(mapId, { checked_at: startedAt }));
      return { mapId, found: 0 };
    }

    await step.run("place", async () => {
      try {
        await placeInIdeas(map, ids);
      } catch (err) {
        // They are still new posts, only under no idea.
        log.warn("New posts not placed", { mapId, error: (err as Error).message });
      }
    });
    await step.run("finish", async () => {
      const total = await countItems(mapId);
      const ideas: MapIdea[] = [];
      for (const idea of map.ideas ?? []) {
        ideas.push({ ...idea, itemCount: (await countItems(mapId, idea.key)) ?? idea.itemCount });
      }
      await setMap(mapId, {
        checked_at: startedAt,
        ideas,
        ...(total != null && { item_count: total }),
        cost_usd: Number(map.cost_usd ?? 0) + usd,
      });
    });
    log.info("Checked a creator", { mapId, found: ids.length, usd });
    return { mapId, found: ids.length };
  },
);

interface Found {
  ids: string[];
  usd: number;
}

/** Of these rows, the ones the map doesn't hold yet, stored as new. */
async function addNew(map: CheckedMap, rows: ItemRow[], foundAt: string): Promise<string[]> {
  if (rows.length === 0) return [];
  const { data, error } = await supabase
    .from("account_map_items")
    .select("item_id")
    .eq("map_id", map.id)
    .in(
      "item_id",
      rows.map((r) => r.item_id),
    );
  if (error) throw error;
  const held = new Set((data ?? []).map((r) => r.item_id as string));
  const fresh = rows.filter((r) => !held.has(r.item_id));
  if (fresh.length > 0) await saveRows(map.id, fresh, { found_at: foundAt, unseen: true });
  return fresh.map((r) => r.item_id);
}

async function newPosts(step: Step, map: CheckedMap, startedAt: string): Promise<Found> {
  if (!apifyConfigured()) throw new Error("Apify is not set up");
  // By date: asked by the exact time (since_time), the scraper answers with nothing.
  // Replies are left out whatever the map was made with: the parts of a thread
  // already held would come back as posts of their own.
  const since = checkSince(map).slice(0, 10);
  const started = await step.run("start-tweets", () =>
    startRun(ACTORS.tweets, {
      searchTerms: [tweetSearch(map.handle, { mode: "since", since }, true)],
      maxItems: MAX_POSTS,
      sort: "Latest",
    }),
  );
  const run = await waitForRun(step, "tweets", started);
  const { ids, openers } = await step.run("save-tweets", async () => {
    const items = await datasetItems<ScrapedTweet>(run.datasetId, MAX_POSTS + 50);
    const rows = tweetRows(items, map.handle, true).slice(0, MAX_POSTS);
    const added = await addNew(map, rows, startedAt);
    return { ids: added, openers: threadCandidates(items, added) };
  });
  if (ids.length > 0) {
    await readThreads(step, map, openers);
    await step.run("link-posts", () => linkItems(map, ids));
  }
  return { ids, usd: run.usd };
}

async function newOnReddit(step: Step, map: CheckedMap, startedAt: string): Promise<Found> {
  if (!apifyConfigured()) throw new Error("Apify is not set up");
  const since = checkSince(map);
  const recent = async (limit: number) => {
    const read = await readRedditUser(step, map.handle, "overview", limit);
    if (!read) throw new Error("Reddit wouldn't show this user's posts");
    const items = await datasetItems<RedditItem>(read.datasetId, limit + 10);
    const rows = redditRows(items).filter((r) => (r.published_at ?? "") >= since);
    return { rows, usd: read.usd, all: rows.length > 0 && rows.length === read.found };
  };
  // Every item read is paid for, so a few, and more only when none of them is old.
  let latest = await recent(CHECK_FIRST);
  let usd = latest.usd;
  if (latest.all && latest.rows.length >= CHECK_FIRST) {
    latest = await recent(MAX_POSTS);
    usd += latest.usd;
  }
  const ids = await step.run("save-reddit", () => addNew(map, latest.rows, startedAt));
  if (ids.length > 0) await step.run("link-reddit", () => linkItems(map, ids));
  return { ids, usd };
}

async function newUploads(step: Step, map: CheckedMap, startedAt: string): Promise<Found> {
  const ids = await step.run("save-videos", async () => {
    const { data, error } = await supabase
      .from("account_map_items")
      .select("item_id,title")
      .eq("map_id", map.id)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(1000);
    if (error) throw error;
    const held = (data ?? []) as { item_id: string; title: string | null }[];
    const channelId = /^UC[A-Za-z0-9_-]{22}$/.test(map.handle)
      ? map.handle
      : (await fetchVideoChannels(held.slice(0, 5).map((r) => r.item_id)))[0]?.channelId;
    if (!channelId) throw new Error("The channel could not be found");
    const rows = newVideos(await fetchChannelVideos(channelId), {
      since: checkSince(map),
      ids: new Set(held.map((r) => r.item_id)),
      titles: held.flatMap((r) => r.title ?? []),
    });
    return addNew(map, rows.slice(0, MAX_VIDEOS), startedAt);
  });
  if (ids.length === 0) return { ids, usd: 0 };
  await step.run("link-videos", () => linkItems(map, ids));
  // Without the scraper a new video still shows, by its title.
  const usd = apifyConfigured() ? await readVideos(step, map, ids) : 0;
  return { ids, usd };
}

async function placeInIdeas(map: CheckedMap, ids: string[]): Promise<void> {
  const ideas = map.ideas ?? [];
  if (ideas.length === 0) return;
  const { data, error } = await supabase
    .from("account_map_items")
    .select("item_id,title,text,likes,views")
    .eq("map_id", map.id)
    .in("item_id", ids);
  if (error) throw error;
  const rows = (data ?? []) as Pick<ItemRow, "item_id" | "title" | "text" | "likes" | "views">[];
  if (rows.length === 0) return;
  const placed = await placeItems(
    accountName(map),
    itemWords(map.platform),
    ideas,
    rows.map((r, i) => ({
      ref: i + 1,
      title: r.title,
      text: r.text,
      likes: r.likes,
      views: r.views,
    })),
  );
  for (const key of new Set(placed.values())) {
    const { error: placeError } = await supabase
      .from("account_map_items")
      .update({ idea_key: key })
      .eq("map_id", map.id)
      .in(
        "item_id",
        [...placed].filter(([, k]) => k === key).map(([ref]) => rows[ref - 1].item_id),
      );
    if (placeError) throw placeError;
  }
}

async function countItems(mapId: string, ideaKey?: string): Promise<number | null> {
  let query = supabase
    .from("account_map_items")
    .select("item_id", { count: "exact", head: true })
    .eq("map_id", mapId);
  if (ideaKey) query = query.eq("idea_key", ideaKey);
  const { count, error } = await query;
  if (error) throw error;
  return count;
}
