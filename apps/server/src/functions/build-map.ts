import { jobs, NonRetriableError } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";
import { ACTORS, datasetItems, startRun, waitRun } from "../services/apify.js";
import { plain, redditRows, type RedditItem } from "../services/map-reddit.js";
import {
  accountName,
  itemWords,
  scopeLimit,
  tweetRows,
  tweetSearch,
  videoRows,
  type ItemRow,
  type ScrapedTweet,
  type ScrapedVideo,
} from "../services/map-sources.js";
import { threadCandidates } from "../services/map-threads.js";
import { groupAccount, type GroupInput } from "../services/map-ai.js";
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
 * Builds one account map (ADR 0078): fetch the posts or videos at Apify,
 * read each video's transcript into a short note, then group everything
 * into ideas with Claude. Progress is written to the map's row as it goes.
 * Every post or video becomes an unsaved clip, transcript and all (ADR 0080).
 */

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
        progress: `Finding ${itemWords(map.platform)}`,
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
      await readThreads(step, map, openers, (done) =>
        setMap(mapId, { progress: `Reading threads, ${done} of ${openers.length} posts` }),
      );
      // After the threads are whole: their parts are not items, so not clips.
      await step.run("link-posts", () => linkItems(map));
    } else if (map.platform === "reddit") {
      // Half posts at most, so that someone who mostly answers still has theirs in.
      const half = Math.ceil(limit / 2);
      const [posts, avatarUrl] = await Promise.all([
        readRedditUser(step, map.handle, "posts", half),
        step.run("picture", () => redditPicture(map.handle)),
      ]);
      const room = limit - (posts?.found ?? 0);
      const comments = room > 0 ? await readRedditUser(step, map.handle, "comments", room) : null;
      usd += (posts?.usd ?? 0) + (comments?.usd ?? 0);
      await step.run("save-reddit", async () => {
        const items: RedditItem[] = [];
        for (const read of [posts, comments]) {
          if (read) items.push(...(await datasetItems<RedditItem>(read.datasetId, limit + 10)));
        }
        const since = map.scope.mode === "since" ? map.scope.since : "";
        const rows = redditRows(items).filter((r) => (r.published_at ?? "") >= since);
        if (rows.length === 0)
          throw new NonRetriableError("No posts or comments to see for this user");
        await saveRows(mapId, rows);
        await setMap(mapId, {
          item_count: rows.length,
          cost_usd: usd,
          ...(avatarUrl && { avatar_url: avatarUrl }),
        });
      });
      await step.run("link-reddit", () => linkItems(map));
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
      await step.run("link-videos", () => linkItems(map));

      // ── Read: transcripts → a note per video ──
      usd += await readVideos(step, map, videoIds, (done) =>
        setMap(mapId, {
          status: "reading",
          progress: `Watching ${done} of ${videoIds.length} videos`,
        }),
      );
      await step.run("video-cost", () => setMap(mapId, { cost_usd: usd }));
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
      const name = accountName({ ...map, name: (m?.name as string | null) ?? null });
      const grouping = await groupAccount(name, itemWords(map.platform), inputs);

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
    // Mapped again: the new map is the one followed from here.
    await step.run("keep-following", () => keepFollowing(mapId));
    return { mapId };
  },
);

/** A Reddit user's picture. Best effort: a map works without one. */
async function redditPicture(handle: string): Promise<string | null> {
  try {
    const run = await startRun(ACTORS.redditProfile, { usernames: [handle] }, 60);
    const done = await waitRun(run.id, 45);
    if (done.status !== "SUCCEEDED") return null;
    const [user] = await datasetItems<{ snoovatar_img?: string; icon_img?: string }>(
      done.datasetId,
      1,
    );
    const url = plain(user?.snoovatar_img || user?.icon_img || "");
    return /^https:\/\//.test(url) ? url : null;
  } catch {
    return null;
  }
}

/** If an older map of the same account is followed, follow this one instead. */
async function keepFollowing(mapId: string): Promise<void> {
  const { data: map } = await supabase
    .from("account_maps")
    .select("user_id,platform,handle")
    .eq("id", mapId)
    .maybeSingle();
  if (!map) return;
  const { data: followed, error } = await supabase
    .from("account_maps")
    .select("id,handle")
    .eq("user_id", map.user_id)
    .eq("platform", map.platform)
    .eq("followed", true)
    .neq("id", mapId);
  if (error) throw error;
  const older = ((followed ?? []) as { id: string; handle: string }[])
    .filter((m) => m.handle.toLowerCase() === (map.handle as string).toLowerCase())
    .map((m) => m.id);
  if (older.length === 0) return;
  await setMap(mapId, { followed: true });
  const { error: stopError } = await supabase
    .from("account_maps")
    .update({ followed: false })
    .in("id", older);
  if (stopError) throw stopError;
}
