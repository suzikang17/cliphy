import { Hono } from "hono";
import { PRO_FEATURES } from "@cliphy/shared";
import type { AccountMap, MapItem, MapPreview, MapScope } from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { requirePro } from "../middleware/require-pro.js";
import { supabase } from "../lib/supabase.js";
import { jobs } from "../lib/jobs.js";
import { apifyConfigured } from "../services/apify.js";
import {
  estimate,
  parseSource,
  profileFor,
  scopeLimit,
  validScope,
} from "../services/map-sources.js";

/** Account maps (ADR 0078). Starting one spends Apify credit: Pro only, a few a day. */
export const mapRoutes = new Hono<AppEnv>();
mapRoutes.use("*", authMiddleware);

export const MAPS_PER_DAY = 5;
const DEFAULT_SCOPE: MapScope = { mode: "latest", count: 100 };
const MAP_COLUMNS =
  "id,platform,handle,name,avatar_url,url,scope,skip_replies,status,progress,error,item_count,duplicate_count,thesis,ideas,created_at,ready_at";

export function toAccountMap(row: Record<string, unknown>): AccountMap {
  return {
    id: row.id as string,
    platform: row.platform as AccountMap["platform"],
    handle: row.handle as string,
    name: (row.name as string | null) ?? null,
    avatarUrl: (row.avatar_url as string | null) ?? null,
    url: row.url as string,
    scope: row.scope as MapScope,
    skipReplies: Boolean(row.skip_replies),
    status: row.status as AccountMap["status"],
    progress: (row.progress as string | null) ?? null,
    error: (row.error as string | null) ?? null,
    itemCount: (row.item_count as number) ?? 0,
    duplicateCount: (row.duplicate_count as number) ?? 0,
    thesis: (row.thesis as string | null) ?? null,
    ideas: (row.ideas as AccountMap["ideas"]) ?? [],
    createdAt: row.created_at as string,
    readyAt: (row.ready_at as string | null) ?? null,
  };
}

export function toMapItem(row: Record<string, unknown>): MapItem {
  return {
    id: row.item_id as string,
    kind: row.kind as MapItem["kind"],
    url: row.url as string,
    title: (row.title as string | null) ?? null,
    text: (row.text as string) ?? "",
    publishedAt: (row.published_at as string | null) ?? null,
    likes: (row.likes as number | null) ?? null,
    views: row.views == null ? null : Number(row.views),
    durationSeconds: (row.duration_seconds as number | null) ?? null,
    thumbnailUrl: (row.thumbnail_url as string | null) ?? null,
    ideaKey: (row.idea_key as string | null) ?? null,
  };
}

/** Best first: most liked posts, most watched videos. */
export function byReach(a: MapItem, b: MapItem): number {
  return (b.likes ?? b.views ?? 0) - (a.likes ?? a.views ?? 0);
}

mapRoutes.post("/preview", async (c) => {
  const body = await c.req
    .json<{ source?: string; scope?: unknown }>()
    .catch(() => ({}) as { source?: string; scope?: unknown });
  const source = parseSource(body.source ?? "");
  if (!source) return c.json({ error: "Paste an X account or a YouTube channel" }, 400);
  const scope = body.scope === undefined ? DEFAULT_SCOPE : validScope(body.scope);
  if (!scope) return c.json({ error: "Invalid scope" }, 400);
  const profile = await profileFor(source);
  const limit = scopeLimit(scope);
  const items =
    scope.mode === "latest" && profile.total != null ? Math.min(limit, profile.total) : limit;
  const preview: MapPreview = {
    platform: source.platform,
    handle: source.handle,
    url: source.url,
    name: profile.name,
    avatarUrl: profile.avatarUrl,
    total: profile.total,
    estimate: estimate(source.platform, items),
  };
  return c.json({ preview });
});

mapRoutes.post("/", requirePro(PRO_FEATURES.ACCOUNT_MAPS), async (c) => {
  const userId = c.get("userId");
  const body = await c.req
    .json<{ source?: string; scope?: unknown; skipReplies?: boolean }>()
    .catch(() => ({}) as { source?: string; scope?: unknown; skipReplies?: boolean });
  const source = parseSource(body.source ?? "");
  if (!source) return c.json({ error: "Paste an X account or a YouTube channel" }, 400);
  const scope = validScope(body.scope);
  if (!scope) return c.json({ error: "Invalid scope" }, 400);
  if (!apifyConfigured()) return c.json({ error: "Maps are not set up on this server" }, 503);

  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await supabase
    .from("account_maps")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if ((count ?? 0) >= MAPS_PER_DAY) {
    return c.json({ error: `You can start ${MAPS_PER_DAY} maps a day` }, 429);
  }

  const profile = await profileFor(source);
  const { data, error } = await supabase
    .from("account_maps")
    .insert({
      user_id: userId,
      platform: source.platform,
      handle: source.handle,
      url: source.url,
      name: profile.name,
      avatar_url: profile.avatarUrl,
      scope,
      skip_replies: body.skipReplies !== false,
      status: "queued",
      progress: "Starting",
    })
    .select(MAP_COLUMNS)
    .single();
  if (error || !data) return c.json({ error: "Failed to start the map" }, 500);
  await jobs.send({
    name: "map/build.requested",
    data: { mapId: data.id, userId },
    id: `map-${data.id}`,
  });
  return c.json({ map: toAccountMap(data) }, 201);
});

mapRoutes.get("/", async (c) => {
  const { data, error } = await supabase
    .from("account_maps")
    .select(MAP_COLUMNS)
    .eq("user_id", c.get("userId"))
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return c.json({ error: "Failed to load maps" }, 500);
  return c.json({ maps: (data ?? []).map(toAccountMap) });
});

async function ownMap(userId: string, id: string) {
  const { data } = await supabase
    .from("account_maps")
    .select(MAP_COLUMNS)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  return data ? toAccountMap(data) : null;
}

mapRoutes.get("/:id", async (c) => {
  const map = await ownMap(c.get("userId"), c.req.param("id"));
  if (!map) return c.json({ error: "Map not found" }, 404);
  const ids = map.ideas.flatMap((i) => i.startWith.map((s) => s.id));
  let items: MapItem[] = [];
  if (ids.length) {
    const { data } = await supabase
      .from("account_map_items")
      .select("*")
      .eq("map_id", map.id)
      .in("item_id", ids);
    items = (data ?? []).map(toMapItem);
  }
  return c.json({ map, items });
});

mapRoutes.get("/:id/ideas/:key", async (c) => {
  const map = await ownMap(c.get("userId"), c.req.param("id"));
  if (!map) return c.json({ error: "Map not found" }, 404);
  const idea = map.ideas.find((i) => i.key === c.req.param("key"));
  if (!idea) return c.json({ error: "Idea not found" }, 404);
  const { data, error } = await supabase
    .from("account_map_items")
    .select("*")
    .eq("map_id", map.id)
    .eq("idea_key", idea.key);
  if (error) return c.json({ error: "Failed to load the idea" }, 500);
  return c.json({ idea, items: (data ?? []).map(toMapItem).sort(byReach) });
});

mapRoutes.delete("/:id", async (c) => {
  const { data, error } = await supabase
    .from("account_maps")
    .delete()
    .eq("id", c.req.param("id"))
    .eq("user_id", c.get("userId"))
    .select("id");
  if (error) return c.json({ error: "Failed to delete the map" }, 500);
  if (!data?.length) return c.json({ error: "Map not found" }, 404);
  return c.json({ deleted: true });
});
