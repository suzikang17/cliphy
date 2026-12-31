import { Hono } from "hono";
import { MAP_CHAT_PER_DAY, PRO_FEATURES } from "@cliphy/shared";
import type { AccountMap, MapChatMessage, MapItem, MapPreview, MapScope } from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { requirePro } from "../middleware/require-pro.js";
import { supabase } from "../lib/supabase.js";
import { jobs } from "../lib/jobs.js";
import { apifyConfigured } from "../services/apify.js";
import { checksOf, isDue } from "../services/creator-checks.js";
import { askAccount, chatContext, renumberSources, restoreRefs } from "../services/map-ai.js";
import {
  estimate,
  resolveSource,
  profileFor,
  scopeLimit,
  validScope,
} from "../services/map-sources.js";

/** Account maps (ADR 0078). Starting one spends Apify credit: Pro only, a few a day. */
export const mapRoutes = new Hono<AppEnv>();
mapRoutes.use("*", authMiddleware);

export const MAPS_PER_DAY = 5;
/** Creators one person can follow: each check costs a little. */
export const FOLLOW_MAX = 30;
/** What a creator's page shows of what checks found. */
const LATEST_DAYS = 14;
const LATEST_MAX = 30;
const DEFAULT_SCOPE: MapScope = { mode: "latest", count: 100 };
const MAP_COLUMNS =
  "id,platform,handle,name,avatar_url,url,scope,skip_replies,status,progress,error,item_count,duplicate_count,thesis,ideas,created_at,ready_at,followed,checked_at";

/** An item, and whether its clip is saved. Never the clip itself: its transcript is long. */
const ITEM_COLUMNS =
  "item_id,kind,url,title,text,published_at,likes,views,duration_seconds,thumbnail_url,idea_key,clip_id,unseen,clip:clips(saved_at,deleted_at)";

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
    followed: Boolean(row.followed),
    checkedAt: (row.checked_at as string | null) ?? null,
    newCount: 0,
  };
}

export function toMapItem(row: Record<string, unknown>): MapItem {
  const clip = row.clip as { saved_at: string | null; deleted_at: string | null } | null;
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
    ...(row.unseen === true && { isNew: true as const }),
    ...(clip && !clip.deleted_at && { clipId: row.clip_id as string, saved: !!clip.saved_at }),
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
  const source = await resolveSource(body.source ?? "");
  if (!source)
    return c.json({ error: "Paste an X account, a YouTube channel, or one of its videos" }, 400);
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
  const source = await resolveSource(body.source ?? "");
  if (!source)
    return c.json({ error: "Paste an X account, a YouTube channel, or one of its videos" }, 400);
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
  const maps = (data ?? []).map(toAccountMap);
  const fresh = await newCounts(maps.map((m) => m.id));
  return c.json({ maps: maps.map((m) => ({ ...m, newCount: fresh.get(m.id) ?? 0 })) });
});

/** Map id → how many items checks found since it was last opened. */
async function newCounts(ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (ids.length === 0) return counts;
  // A failure here only leaves out the marks.
  const { data } = await supabase
    .from("account_map_items")
    .select("map_id")
    .in("map_id", ids)
    .eq("unseen", true);
  for (const r of (data ?? []) as { map_id: string }[]) {
    counts.set(r.map_id, (counts.get(r.map_id) ?? 0) + 1);
  }
  return counts;
}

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
      .select(ITEM_COLUMNS)
      .eq("map_id", map.id)
      .in("item_id", ids);
    items = (data ?? []).map(toMapItem);
  }
  const [found, fresh, checks] = await Promise.all([
    supabase
      .from("account_map_items")
      .select(ITEM_COLUMNS)
      .eq("map_id", map.id)
      .gte("found_at", new Date(Date.now() - LATEST_DAYS * 86_400_000).toISOString())
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(LATEST_MAX),
    newCounts([map.id]),
    checksOf(c.get("userId")),
  ]);
  return c.json({
    map: { ...map, newCount: fresh.get(map.id) ?? 0 },
    items,
    latest: (found.data ?? []).map(toMapItem),
    checks,
  });
});

/** PATCH /:id { followed } — check this creator for new posts, or stop. */
mapRoutes.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const { followed } = await c.req
    .json<{ followed?: unknown }>()
    .catch(() => ({}) as { followed?: unknown });
  if (typeof followed !== "boolean")
    return c.json({ error: "followed must be true or false" }, 400);
  if (followed) {
    // Stopping is for anyone; each check spends a little, so following is Pro.
    const refused = await requirePro(PRO_FEATURES.ACCOUNT_MAPS)(c, async () => {});
    if (refused) return refused;
    const { count } = await supabase
      .from("account_maps")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("followed", true);
    if ((count ?? 0) >= FOLLOW_MAX) {
      return c.json({ error: `You can follow ${FOLLOW_MAX} creators` }, 400);
    }
  }
  const { data, error } = await supabase
    .from("account_maps")
    .update({ followed })
    .eq("id", c.req.param("id"))
    .eq("user_id", userId)
    .select(MAP_COLUMNS)
    .maybeSingle();
  if (error) return c.json({ error: "Failed to change that" }, 500);
  if (!data) return c.json({ error: "Map not found" }, 404);
  const map = toAccountMap(data);
  // What they posted since the map was made shows now, not tomorrow.
  let checking = false;
  if (
    followed &&
    map.status === "ready" &&
    isDue(await checksOf(userId), map.checkedAt ?? map.readyAt)
  ) {
    try {
      await jobs.send({ name: "creator/check.requested", data: { mapId: map.id, userId } });
      checking = true;
    } catch {
      // The morning's check finds them.
    }
  }
  return c.json({ map, checking });
});

/** POST /:id/seen — she has opened the creator: nothing is new any more. */
mapRoutes.post("/:id/seen", async (c) => {
  const map = await ownMap(c.get("userId"), c.req.param("id"));
  if (!map) return c.json({ error: "Map not found" }, 404);
  const { error } = await supabase
    .from("account_map_items")
    .update({ unseen: false })
    .eq("map_id", map.id)
    .eq("unseen", true);
  if (error) return c.json({ error: "Failed to mark them seen" }, 500);
  return c.json({ seen: true });
});

mapRoutes.get("/:id/ideas/:key", async (c) => {
  const map = await ownMap(c.get("userId"), c.req.param("id"));
  if (!map) return c.json({ error: "Map not found" }, 404);
  const idea = map.ideas.find((i) => i.key === c.req.param("key"));
  if (!idea) return c.json({ error: "Idea not found" }, 404);
  const { data, error } = await supabase
    .from("account_map_items")
    .select(ITEM_COLUMNS)
    .eq("map_id", map.id)
    .eq("idea_key", idea.key);
  if (error) return c.json({ error: "Failed to load the idea" }, 500);
  return c.json({ idea, items: (data ?? []).map(toMapItem).sort(byReach) });
});

mapRoutes.delete("/:id", async (c) => {
  // With the clips nobody saved and no other map links.
  const { data: deleted, error } = await supabase.rpc("delete_account_map", {
    p_user_id: c.get("userId"),
    p_map_id: c.req.param("id"),
  });
  if (error) return c.json({ error: "Failed to delete the map" }, 500);
  if (!deleted) return c.json({ error: "Map not found" }, 404);
  return c.json({ deleted: true });
});

// ── Ask the account ──────────────────────────────────────────────────────

/** Turns of history sent with each question. */
const CHAT_HISTORY = 12;

async function chatState(userId: string, id: string) {
  const { data } = await supabase
    .from("account_maps")
    .select(`${MAP_COLUMNS},chat_messages`)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return null;
  return {
    map: toAccountMap(data),
    messages: ((data as { chat_messages?: MapChatMessage[] }).chat_messages ??
      []) as MapChatMessage[],
  };
}

async function itemsById(mapId: string, ids: string[]): Promise<MapItem[]> {
  if (ids.length === 0) return [];
  const { data } = await supabase
    .from("account_map_items")
    .select(ITEM_COLUMNS)
    .eq("map_id", mapId)
    .in("item_id", [...new Set(ids)]);
  return (data ?? []).map(toMapItem);
}

mapRoutes.get("/:id/chat", async (c) => {
  const state = await chatState(c.get("userId"), c.req.param("id"));
  if (!state) return c.json({ error: "Map not found" }, 404);
  const items = await itemsById(
    state.map.id,
    state.messages.flatMap((m) => m.sourceIds),
  );
  return c.json({ messages: state.messages, items });
});

mapRoutes.post("/:id/chat", async (c) => {
  const state = await chatState(c.get("userId"), c.req.param("id"));
  if (!state) return c.json({ error: "Map not found" }, 404);
  if (state.map.status !== "ready") return c.json({ error: "This map isn't ready yet" }, 409);
  const body = await c.req.json<{ question?: string }>().catch(() => ({}) as { question?: string });
  const question = (body.question ?? "").trim().slice(0, 2000);
  if (!question) return c.json({ error: "question is required" }, 400);

  const dayAgo = Date.now() - 86_400_000;
  const asked = state.messages.filter(
    (m) => m.role === "user" && Date.parse(m.at) >= dayAgo,
  ).length;
  if (asked >= MAP_CHAT_PER_DAY) {
    return c.json({ error: `You can ask ${MAP_CHAT_PER_DAY} questions a day per map` }, 429);
  }

  const { data, error } = await supabase
    .from("account_map_items")
    .select("item_id,title,text,published_at")
    .eq("map_id", state.map.id)
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("item_id");
  if (error) return c.json({ error: "Failed to load the map" }, 500);
  const rows = (data ?? []) as {
    item_id: string;
    title: string | null;
    text: string;
    published_at: string | null;
  }[];
  const refOf = new Map(rows.map((r, i) => [r.item_id, i + 1]));

  const context = chatContext(
    state.map.name ?? (state.map.platform === "x" ? `@${state.map.handle}` : state.map.handle),
    state.map.thesis,
    state.map.ideas,
    rows.map((r, i) => ({ ref: i + 1, title: r.title, text: r.text, publishedAt: r.published_at })),
  );
  const history = state.messages.slice(-CHAT_HISTORY).map((m) => ({
    role: m.role,
    text:
      m.role === "assistant"
        ? restoreRefs(
            m.text,
            m.sourceIds.map((id) => refOf.get(id)),
          )
        : m.text,
  }));

  const raw = await askAccount(context, history, question);
  const { text, refs } = renumberSources(raw, rows.length);
  const now = new Date().toISOString();
  const message: MapChatMessage = {
    role: "assistant",
    text,
    sourceIds: refs.map((n) => rows[n - 1].item_id),
    at: now,
  };
  const messages = [
    ...state.messages,
    { role: "user" as const, text: question, sourceIds: [], at: now },
    message,
  ];
  const { error: saveErr } = await supabase
    .from("account_maps")
    .update({ chat_messages: messages })
    .eq("id", state.map.id);
  if (saveErr) return c.json({ error: "Failed to save the answer" }, 500);
  return c.json({ message, items: await itemsById(state.map.id, message.sourceIds) });
});

mapRoutes.delete("/:id/chat", async (c) => {
  const { data, error } = await supabase
    .from("account_maps")
    .update({ chat_messages: [] })
    .eq("id", c.req.param("id"))
    .eq("user_id", c.get("userId"))
    .select("id");
  if (error) return c.json({ error: "Failed to clear the chat" }, 500);
  if (!data?.length) return c.json({ error: "Map not found" }, 404);
  return c.json({ cleared: true });
});
