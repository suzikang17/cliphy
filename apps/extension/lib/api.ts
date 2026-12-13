import type { QuickSaveBody, QuickSaveResponse } from "./save/quickSave";
import type {
  ClosedGroup,
  ClosedGroupPage,
  PageOverrideItem,
  PinPageResponse,
} from "@cliphy/shared";
import { API_ROUTES } from "@cliphy/shared";
import type {
  PinnedItem,
  ViewQuery,
  QueueAddRequest,
  QueueAddResponse,
  SummaryResponse,
  TagsResponse,
  UsageResponse,
  Summary,
  ProRequiredResponse,
  BulkAutoTagResponse,
  ChatMessage,
  ChatResponse,
  SummaryJson,
  UserSettings,
  SummaryLanguageCode,
  TabInput,
  OrganizeTabsResponse,
  TabHintsResponse,
  TrailCaptureItem,
  TrailListResponse,
  TrailSettings,
  TabCluster,
} from "@cliphy/shared";
import { getAccessToken, isTokenExpired, refreshAccessToken } from "./auth";
import { Sentry } from "./sentry";

const API_URL = (import.meta.env.VITE_API_URL as string) ?? "http://localhost:3001";

/**
 * Thrown when the server returns 401 after a refresh attempt has already been tried.
 * Indicates the session is truly expired and the user should re-authenticate.
 */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

/**
 * Thrown when the server returns 429 with a RATE_LIMITED code.
 * Carries the limit and plan so UI can show a specific message.
 */
export class RateLimitError extends Error {
  readonly code = "rate_limited" as const;
  readonly limit: number;
  readonly plan: string;

  constructor(body: { error: string; limit: number; plan: string }) {
    super(body.error);
    this.name = "RateLimitError";
    this.limit = body.limit;
    this.plan = body.plan;
  }
}

/**
 * Custom error for 402 Pro Required responses.
 * Carries the upgrade URL and feature name so UI can show contextual prompts.
 */
export class ProRequiredError extends Error {
  readonly code = "pro_required" as const;
  readonly feature: string;
  readonly upgradeUrl: string;

  constructor(body: ProRequiredResponse) {
    super(body.error);
    this.name = "ProRequiredError";
    this.feature = body.feature;
    this.upgradeUrl = body.upgrade_url;
  }
}

/**
 * Thrown when a free user exceeds their unique tag limit.
 */
export class TagLimitError extends Error {
  readonly code = "TAG_LIMIT" as const;
  readonly limit: number;
  readonly plan: string;

  constructor(body: { error: string; limit: number; plan: string }) {
    super(body.error);
    this.name = "TagLimitError";
    this.limit = body.limit;
    this.plan = body.plan;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let token = await getAccessToken();

  // Proactively refresh if token is expired or about to expire
  if (token && isTokenExpired(token)) {
    token = await refreshAccessToken();
  }

  const doFetch = async (authToken: string | null) => {
    const res = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...options?.headers,
      },
    });
    return res;
  };

  let res: Response;
  try {
    res = await doFetch(token);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error("You're offline. Check your connection and try again.", { cause: err });
    }
    Sentry.captureException(err);
    throw err;
  }

  // If 401 despite proactive check, try refreshing once more
  if (res.status === 401 && token) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await doFetch(newToken);
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));

    // 401 after refresh attempt — session is truly expired
    if (res.status === 401) {
      throw new AuthError(body.error || "Session expired");
    }

    // 402: Pro feature required — throw specialized error
    if (res.status === 402 && body.code === "pro_required") {
      throw new ProRequiredError(body as ProRequiredResponse);
    }

    // 403: Tag limit reached — throw specialized error
    if (res.status === 403 && body.code === "TAG_LIMIT") {
      throw new TagLimitError(body as { error: string; limit: number; plan: string });
    }

    // 429: Rate limited — throw specialized error
    if (res.status === 429 && body.code === "RATE_LIMITED") {
      throw new RateLimitError(body as { error: string; limit: number; plan: string });
    }

    // Report 5xx and other unexpected status codes to Sentry
    if (res.status >= 500) {
      Sentry.captureException(new Error(body.error || `Request failed: ${res.status}`), {
        extra: { status: res.status, path },
      });
    }

    throw Object.assign(new Error(body.error || `Request failed: ${res.status}`), {
      status: res.status,
    });
  }

  return res.json();
}

export async function getUser() {
  return request<{ user: { email: string; plan: string } }>(API_ROUTES.AUTH.ME);
}

export async function addToQueue(body: QueueAddRequest) {
  return request<QueueAddResponse>(API_ROUTES.QUEUE.ADD, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function addToQueueBatch(videos: Array<{ videoUrl: string }>) {
  return request<{ summaries: Summary[]; added: number; skipped: number }>(API_ROUTES.QUEUE.BATCH, {
    method: "POST",
    body: JSON.stringify({ videos }),
  });
}

export async function getQueue() {
  return request<{ items: Summary[] }>(API_ROUTES.QUEUE.LIST);
}

export async function getSummary(id: string) {
  return request<SummaryResponse>(API_ROUTES.SUMMARIES.ITEM(id));
}

export async function getSummaries(tag?: string, limit?: number) {
  const params = new URLSearchParams();
  if (tag) params.set("tag", tag);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString();
  return request<{ summaries: Summary[] }>(
    qs ? `${API_ROUTES.SUMMARIES.LIST}?${qs}` : API_ROUTES.SUMMARIES.LIST,
  );
}

export async function getUsage() {
  return request<UsageResponse>(API_ROUTES.USAGE.INFO);
}

export async function deleteSummary(id: string) {
  return request<{ deleted: true }>(API_ROUTES.SUMMARIES.ITEM(id), {
    method: "DELETE",
  });
}

export async function deleteQueueItem(id: string) {
  return request<{ deleted: true }>(API_ROUTES.QUEUE.ITEM(id), {
    method: "DELETE",
  });
}

export async function retryQueueItem(id: string) {
  return request<{ summary: Summary }>(API_ROUTES.QUEUE.RETRY(id), {
    method: "POST",
  });
}

export async function updateSummaryTags(id: string, tags: string[]) {
  return request<{ tags: string[]; suggestedTags: string[] }>(API_ROUTES.SUMMARIES.TAGS(id), {
    method: "PATCH",
    body: JSON.stringify({ tags }),
  });
}

export async function dismissSuggestedTag(id: string, tag: string) {
  return request<{ suggestedTags: string[] }>(API_ROUTES.SUMMARIES.SUGGESTED_TAG(id, tag), {
    method: "DELETE",
  });
}

export async function getAllTags() {
  return request<TagsResponse>(API_ROUTES.TAGS.LIST);
}

export async function autoTagBulk(summaryIds: string[]): Promise<BulkAutoTagResponse> {
  return request<BulkAutoTagResponse>(API_ROUTES.SUMMARIES.AUTO_TAG_BULK, {
    method: "POST",
    body: JSON.stringify({ summaryIds }),
  });
}

export async function createCheckout() {
  return request<{ url: string }>(API_ROUTES.BILLING.CHECKOUT, {
    method: "POST",
  });
}

export async function createPortal() {
  return request<{ url: string }>(API_ROUTES.BILLING.PORTAL, {
    method: "POST",
  });
}

export async function getChatHistory(id: string) {
  return request<{ messages: ChatMessage[] }>(API_ROUTES.SUMMARIES.CHAT(id), {
    method: "GET",
  });
}

export async function chatWithSummary(id: string, messages: ChatMessage[]) {
  return request<ChatResponse>(API_ROUTES.SUMMARIES.CHAT(id), {
    method: "POST",
    body: JSON.stringify({ messages }),
  });
}

export async function updateSummaryJson(id: string, summaryJson: SummaryJson) {
  return request<{ summary: Summary }>(API_ROUTES.SUMMARIES.UPDATE(id), {
    method: "PATCH",
    body: JSON.stringify({ summary_json: summaryJson }),
  });
}

export async function getSettings() {
  return request<UserSettings>(API_ROUTES.SETTINGS);
}

export async function updateSettings(settings: Partial<UserSettings>) {
  return request<UserSettings>(API_ROUTES.SETTINGS, {
    method: "PATCH",
    body: JSON.stringify(settings),
  });
}

export async function translateSummary(
  id: string,
  language: SummaryLanguageCode,
): Promise<{ summaryJson: SummaryJson; cached: boolean }> {
  return request<{ summaryJson: SummaryJson; cached: boolean }>(
    API_ROUTES.SUMMARIES.TRANSLATE(id),
    {
      method: "POST",
      body: JSON.stringify({ language }),
    },
  );
}

// ── New tab: pins, panels, bookmarks, archive ────────────────

export async function getPins() {
  return request<{ pins: PinnedItem[] }>(API_ROUTES.PINS.LIST);
}

export async function createPin(body: {
  kind: "clip" | "view";
  layout?: "tile" | "panel";
  label?: string;
  iconUrl?: string;
  clipId?: string;
  viewQuery?: ViewQuery;
  position?: number;
}) {
  return request<{ pin: PinnedItem }>(API_ROUTES.PINS.CREATE, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function deletePin(id: string) {
  return request<{ ok: true }>(API_ROUTES.PINS.ITEM(id), { method: "DELETE" });
}

export async function reorderPins(ids: string[]) {
  return request<{ ok: true }>(API_ROUTES.PINS.REORDER, {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
}

export async function getPinItems(id: string) {
  return request<{ clips: Summary[] }>(API_ROUTES.PINS.ITEMS(id));
}

export async function archiveClip(id: string) {
  return request<{ id: string; archivedAt: string }>(API_ROUTES.SUMMARIES.ARCHIVE(id), {
    method: "POST",
  });
}

export async function unarchiveClip(id: string) {
  return request<{ id: string; archivedAt: null }>(API_ROUTES.SUMMARIES.UNARCHIVE(id), {
    method: "POST",
  });
}

/** Today's date in the user's own timezone, as YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function getTodayNote(date: string) {
  return request<{ note: Summary | null }>(API_ROUTES.NOTES.TODAY(date));
}

export async function appendNote(text: string, date: string) {
  return request<{ note: Summary }>(API_ROUTES.NOTES.APPEND, {
    method: "POST",
    body: JSON.stringify({ text, date }),
  });
}

export async function updateNote(id: string, content: string) {
  return request<{ note: Summary }>(API_ROUTES.NOTES.ITEM(id), {
    method: "PATCH",
    body: JSON.stringify({ content }),
  });
}

/**
 * Stow an open tab into the inbox. No pin is created — stowing files something
 * away to deal with later, which is the inbox; tiles are for things you return
 * to. `summarize` picks the enrichment tier: metadata is instant and makes no
 * Claude call, full runs the normal pipeline and counts against usage limits.
 */
export async function stowTab(url: string, summarize: boolean, note?: string) {
  return request<{ clip: Summary }>(API_ROUTES.CLIPS.ADD, {
    method: "POST",
    body: JSON.stringify({ url, tier: summarize ? "full" : "metadata", ...(note && { note }) }),
  });
}

/**
 * Add a site as a bookmark tile: a metadata-tier clip (no Claude pass, but
 * still embedded so it stays searchable) plus a tile pin pointing at it.
 */
export async function addBookmark(url: string, label?: string) {
  const { clip } = await request<{ clip: Summary }>(API_ROUTES.CLIPS.ADD, {
    method: "POST",
    body: JSON.stringify({ url, tier: "metadata" }),
  });
  const { pin } = await createPin({
    kind: "clip",
    layout: "tile",
    clipId: clip.id,
    label: label ?? clip.videoTitle,
  });
  return { clip, pin };
}

// ── Images ───────────────────────────────────────────────────

/** Save image bytes (a dropped file) as an image clip. */
export async function saveImageFile(image: Blob, pageUrl?: string) {
  const query = pageUrl ? `?pageUrl=${encodeURIComponent(pageUrl)}` : "";
  return request<{ clip: Summary }>(`${API_ROUTES.CLIPS.IMAGE}${query}`, {
    method: "POST",
    headers: { "Content-Type": image.type },
    body: image,
  });
}

/** Save an image by its address; the server fetches it. */
export async function saveImageUrl(url: string, pageUrl?: string) {
  return request<{ clip: Summary }>(API_ROUTES.CLIPS.IMAGE_URL, {
    method: "POST",
    body: JSON.stringify({ url, ...(pageUrl && { pageUrl }) }),
  });
}

/** Save a page link as a clip (full tier: summarized like a saved page). */
export async function saveLink(url: string) {
  return request<{ clip: Summary }>(API_ROUTES.CLIPS.ADD, {
    method: "POST",
    body: JSON.stringify({ url }),
  });
}

// ── Tabs view ────────────────────────────────────────────────

/** Classify open tabs into the user's tags / proposed tags / done. Max 60 per call. */
/** `clusters`: tabs worked on together (local activity), sent as grouping evidence. */
export async function organizeTabs(tabs: TabInput[], clusters: TabCluster[] = []) {
  return request<OrganizeTabsResponse>(API_ROUTES.TABS.ORGANIZE, {
    method: "POST",
    body: JSON.stringify(clusters.length ? { tabs, clusters } : { tabs }),
  });
}

export async function getTabHints() {
  return request<TabHintsResponse>(API_ROUTES.TABS.HINTS);
}

/**
 * Upsert a tag's hints and (optionally) keywords. Omitted keywords are left as
 * they are. The row is deleted when both end up empty unless `keep` is set —
 * "Save as tag" uses `keep` to register a tag that has no clips.
 */
export async function putTabHint(
  tag: string,
  hints: string,
  opts: { keep?: boolean; keywords?: string[]; fromProposal?: string } = {},
) {
  return request<{ tag: string; hints: string; keywords: string[] }>(API_ROUTES.TABS.HINT(tag), {
    method: "PUT",
    body: JSON.stringify({
      hints,
      ...(opts.keep && { keep: true }),
      ...(opts.keywords && { keywords: opts.keywords }),
      // "Save as tag": pages the AI proposed under this name get the tag on every device.
      ...(opts.fromProposal && { fromProposal: opts.fromProposal }),
    }),
  });
}

/** Your manual group choices for pages (null clears), persisted across devices. */
export async function putPageOverrides(items: PageOverrideItem[]) {
  return request<{ saved: number }>("/api/tabs/overrides", {
    method: "PUT",
    body: JSON.stringify({ items }),
  });
}

// ── Trail (closed tabs) ──────────────────────────────────────

/** Save closed tabs to the trail. 1–50 per call; sent in small batches by the background tracker. */
export async function captureTrail(items: TrailCaptureItem[]) {
  return request<{ saved: number }>(API_ROUTES.TRAIL.LIST, {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

/** Newest first. `q` matches title, URL and tags; `before` is the previous page's `nextBefore`. */
export async function listTrail({
  q,
  tag,
  before,
  limit = 50,
}: { q?: string; tag?: string; before?: string; limit?: number } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q?.trim()) params.set("q", q.trim());
  if (tag) params.set("tag", tag);
  if (before) params.set("before", before);
  return request<TrailListResponse>(`${API_ROUTES.TRAIL.LIST}?${params}`);
}

export async function deleteTrailItem(id: string) {
  return request<{ deleted: true }>(API_ROUTES.TRAIL.ITEM(id), { method: "DELETE" });
}

/** Save a trail entry as a clip; the server removes it from the trail. */
export async function promoteTrailItem(id: string) {
  return request<{ clip: Summary; tags: string[] }>(API_ROUTES.TRAIL.PROMOTE(id), {
    method: "POST",
  });
}

export async function getTrailSettings() {
  return request<TrailSettings>(API_ROUTES.TRAIL.SETTINGS);
}

/** null keeps entries forever; otherwise 7, 30, 90 or 365 days. */
export async function putTrailSettings(retentionDays: number | null) {
  return request<TrailSettings>(API_ROUTES.TRAIL.SETTINGS, {
    method: "PUT",
    body: JSON.stringify({ retentionDays }),
  });
}

/** ⌘⇧S: save the current page with what the extension sees; returns applied tags. */
export async function quickSaveClip(body: QuickSaveBody) {
  return request<QuickSaveResponse>("/api/clips/quick", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Pin a page: bookmark-tier clip + new-tab tile, out of the trail. Idempotent. */
export async function pinPage(body: { url: string; title?: string; note?: string }) {
  return request<PinPageResponse>(API_ROUTES.PINS.PAGE, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// ── Closed groups ────────────────────────────────────────────

export async function getClosedGroups() {
  return request<{ groups: ClosedGroup[] }>(API_ROUTES.TABS.GROUPS_CLOSED);
}

/** Snapshot what was open in a group before closing it. */
export async function closeGroupSnapshot(key: string, label: string, pages: ClosedGroupPage[]) {
  return request<{ closedAt: string }>(API_ROUTES.TABS.GROUP_CLOSE(key), {
    method: "PUT",
    body: JSON.stringify({ label, pages }),
  });
}

/** Returns the snapshot and removes it server-side. */
export async function resumeGroup(key: string) {
  return request<{ pages: ClosedGroupPage[] }>(API_ROUTES.TABS.GROUP_RESUME(key), {
    method: "POST",
  });
}

// ── Group notes ──────────────────────────────────────────────

export async function getGroupNotes() {
  return request<{ notes: Record<string, string> }>(API_ROUTES.TABS.NOTES);
}

/** An empty note deletes it. */
export async function putGroupNote(tag: string, note: string) {
  return request<{ tag: string; note: string }>(API_ROUTES.TABS.NOTE(tag), {
    method: "PUT",
    body: JSON.stringify({ note }),
  });
}

export function summarizeTabContext(pages: { url: string; title: string; text?: string }[]) {
  return request<{ summary: string }>("/api/tabs/context", {
    method: "POST",
    body: JSON.stringify({ pages }),
  });
}
