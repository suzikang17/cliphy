import { getAccessToken } from "./auth";
import { supabase } from "./supabase";
import type {
  Summary,
  UsageInfo,
  Subscription,
  SubscriptionCreateRequest,
  SubscriptionUpdateRequest,
  GoogleConnectionStatus,
  CheckEmailResponse,
  ApiKey,
  ApiKeyCreateResponse,
  UserSettings,
  VideoDigestResponse,
  PodcastFeed,
  PodcastEpisode,
  PodcastFeedSettings,
  AccountMap,
  CreatorChecks,
  MapChatMessage,
  MapIdea,
  MapItem,
  MapPreview,
  MapScope,
  StartMapRequest,
  LibraryTopic,
  LibraryTopics,
  InboxResponse,
  LibraryCounts,
} from "@cliphy/shared";
import { API_ROUTES } from "@cliphy/shared";
import type { ClipQuery } from "./home";

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "";

export class AuthError extends Error {
  constructor(message = "Session expired") {
    super(message);
    this.name = "AuthError";
  }
}

export class RateLimitError extends Error {
  limit: number;
  plan: string;
  constructor(limit: number, plan: string, message?: string) {
    // The server's own words when it sends some (e.g. a map chat's daily limit).
    super(message || `Monthly limit reached (${limit})`);
    this.name = "RateLimitError";
    this.limit = limit;
    this.plan = plan;
  }
}

export class ProRequiredError extends Error {
  feature: string;
  constructor(feature: string, message?: string) {
    super(message || `Pro required: ${feature}`);
    this.name = "ProRequiredError";
    this.feature = feature;
  }
}

export class TagLimitError extends Error {
  limit: number;
  constructor(message: string, limit: number) {
    super(message);
    this.name = "TagLimitError";
    this.limit = limit;
  }
}

export class DuplicateError extends Error {
  constructor(message = "Video already queued") {
    super(message);
    this.name = "DuplicateError";
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  let token = await getAccessToken();

  if (!token) {
    const { data } = await supabase.auth.refreshSession();
    token = data.session?.access_token ?? null;
    if (!token) throw new AuthError();
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  if (res.status === 401) {
    const { data } = await supabase.auth.refreshSession();
    const newToken = data.session?.access_token;
    if (!newToken) throw new AuthError();

    const retry = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${newToken}`,
        ...options.headers,
      },
    });
    if (retry.status === 401) throw new AuthError();
    return retry.json();
  }

  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    throw new RateLimitError(body.limit, body.plan, body.error);
  }

  if (res.status === 402) {
    const body = await res.json();
    throw new ProRequiredError(body.feature, body.error);
  }

  if (res.status === 403) {
    const body = await res.json().catch(() => ({}));
    if (body.code === "TAG_LIMIT") {
      throw new TagLimitError(body.error || "Tag limit reached", body.limit);
    }
    throw new Error(body.error || `API error ${res.status}`);
  }

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    if (body.code === "DUPLICATE") throw new DuplicateError(body.error);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // The status rides along so a caller can tell a refusal from a server fault.
    throw Object.assign(new Error(body.error || `API error ${res.status}`), {
      status: res.status,
    });
  }

  return res.json();
}

// Queue
/** The Library list, light (a card's worth of each clip): a clip's page fetches the rest. */
export const getQueue = () => apiFetch<{ items: Summary[] }>("/api/queue?lean=1");

/** One page of the Library, newest first; nextOffset is null on the last page. */
export const getQueuePage = ({
  offset,
  limit,
  category,
  source,
  unread,
}: {
  offset: number;
  limit: number;
} & ClipQuery) =>
  apiFetch<{ items: Summary[]; nextOffset: number | null }>(
    `/api/queue?lean=1&limit=${limit}&offset=${offset}` +
      (category ? `&category=${encodeURIComponent(category)}` : "") +
      (source ? `&source=${source}` : "") +
      (unread ? "&unread=1" : ""),
  );

export const getLibraryCounts = () => apiFetch<LibraryCounts>("/api/queue/counts");

export const addToQueue = (body: { videoUrl: string; videoTitle?: string }) =>
  apiFetch<{ summary: Summary; position: number }>("/api/queue", {
    method: "POST",
    body: JSON.stringify(body),
  });

// Universal clip ingest — accepts any URL; the server detects the source type.
export const addClip = (body: { url?: string; imagePath?: string }) =>
  apiFetch<{ clip: Summary }>("/api/clips", {
    method: "POST",
    body: JSON.stringify(body),
  });

export const updateClipTags = (id: string, tags: string[]) =>
  apiFetch<{ tags: string[]; suggestedTags: string[] }>(`/api/summaries/${id}/tags`, {
    method: "PATCH",
    body: JSON.stringify({ tags }),
  });

export const dismissSuggestedTag = (id: string, tag: string) =>
  apiFetch<{ suggestedTags: string[] }>(
    `/api/summaries/${id}/suggested-tags/${encodeURIComponent(tag)}`,
    { method: "DELETE" },
  );

export const archiveClip = (id: string) =>
  apiFetch<{ id: string; archivedAt: string }>(`/api/summaries/${id}/archive`, { method: "POST" });

export const unarchiveClip = (id: string) =>
  apiFetch<{ id: string }>(`/api/summaries/${id}/unarchive`, { method: "POST" });

export const getRelatedClips = (id: string) =>
  apiFetch<{ clips: Summary[] }>(`/api/clips/${id}/related`).then((d) => d.clips);

export const searchClips = (q: string) =>
  apiFetch<{ summaries: Summary[] }>(`/api/summaries/search?q=${encodeURIComponent(q)}`).then(
    (d) => d.summaries,
  );

export const deleteQueueItem = (id: string) =>
  apiFetch<{ deleted: true }>(`/api/queue/${id}`, { method: "DELETE" });

export const retryQueueItem = (id: string) =>
  apiFetch<{ summary: Summary }>(`/api/queue/${id}/retry`, { method: "POST" });

// Summaries
export const getSummaries = (params?: { tag?: string; limit?: number; offset?: number }) => {
  const qs = new URLSearchParams();
  if (params?.tag) qs.set("tag", params.tag);
  if (params?.limit) qs.set("limit", String(params.limit));
  if (params?.offset) qs.set("offset", String(params.offset));
  const query = qs.toString();
  return apiFetch<{ summaries: Summary[]; total: number }>(
    `/api/summaries${query ? `?${query}` : ""}`,
  );
};

export const getSummary = (id: string) => apiFetch<{ summary: Summary }>(`/api/summaries/${id}`);

/** Puts a map's clip in the Library. Twice is safe. */
export const saveClip = (id: string) =>
  apiFetch<{ summary: Summary }>(API_ROUTES.SUMMARIES.SAVE(id), { method: "POST" });

/** Asks for a map's clip to be summarized in full, if it isn't yet. Twice is safe. */
export const readClip = (id: string) =>
  apiFetch<{ summary: Summary }>(API_ROUTES.SUMMARIES.FULL(id), { method: "POST" });

export const deleteSummary = (id: string) =>
  apiFetch<{ deleted: true }>(`/api/summaries/${id}`, { method: "DELETE" });

// Every unread clip, for Mark all read.
export const getInbox = () => apiFetch<InboxResponse>(API_ROUTES.INBOX);

export const markRead = (id: string) =>
  apiFetch<{ id: string; readAt: string | null }>(API_ROUTES.SUMMARIES.READ(id), {
    method: "POST",
  });

export const markUnread = (id: string) =>
  apiFetch<{ id: string; readAt: string | null }>(API_ROUTES.SUMMARIES.UNREAD(id), {
    method: "POST",
  });

// Usage
export const getUsage = () => apiFetch<{ usage: UsageInfo }>("/api/usage");

// Billing
export const createCheckout = () =>
  apiFetch<{ url: string }>("/api/billing/checkout", { method: "POST" });

export const createPortal = () =>
  apiFetch<{ url: string }>("/api/billing/portal", { method: "POST" });

// Subscriptions
export const getSubscriptions = () =>
  apiFetch<{ subscriptions: Subscription[] }>("/api/subscriptions");

export const createSubscription = (body: SubscriptionCreateRequest) =>
  apiFetch<{ subscription: Subscription }>("/api/subscriptions", {
    method: "POST",
    body: JSON.stringify(body),
  });

export const updateSubscription = (id: string, body: SubscriptionUpdateRequest) =>
  apiFetch<{ subscription: Subscription }>(`/api/subscriptions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });

export const deleteSubscription = (id: string) =>
  apiFetch<{ deleted: true }>(`/api/subscriptions/${id}`, { method: "DELETE" });

/** Kick immediate polls of the user's subscriptions (server-throttled). */
export const refreshSubscriptions = () =>
  apiFetch<{ refreshed: number }>("/api/subscriptions/refresh", { method: "POST" });

// Settings
export const getSettings = () => apiFetch<UserSettings>("/api/settings");

export const updateSettings = (body: Partial<UserSettings>) =>
  apiFetch<UserSettings>("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(body),
  });

// Your week: the recap, and new videos and episodes to save or skip
export const getVideoDigest = () => apiFetch<VideoDigestResponse>("/api/digest");

export const buildWeek = () =>
  apiFetch<{ building: true }>("/api/digest/build", { method: "POST" });

export const keepDigestItem = (id: string) =>
  apiFetch<{ clipId: string }>(`/api/digest/${id}/keep`, { method: "POST" });

export const dismissDigestItem = (id: string) =>
  apiFetch<{ dismissed: true }>(`/api/digest/${id}/dismiss`, { method: "POST" });

// API keys (for the Apple Shortcut)
// Connecting the Mac app: the phone confirms the code the Mac shows.
export const claimMacCode = (code: string) =>
  apiFetch<{ paired: true }>("/api/pair/claim", {
    method: "POST",
    body: JSON.stringify({ code }),
  });

export const getApiKeys = () => apiFetch<{ apiKeys: ApiKey[] }>("/api/keys");

export const createApiKey = (name?: string) =>
  apiFetch<ApiKeyCreateResponse>("/api/keys", {
    method: "POST",
    body: JSON.stringify({ name }),
  });

export const deleteApiKey = (id: string) =>
  apiFetch<{ deleted: true }>(`/api/keys/${id}`, { method: "DELETE" });

// Google OAuth
export const getGoogleStatus = () => apiFetch<GoogleConnectionStatus>("/api/auth/google/status");

export const getGoogleConnectUrl = () =>
  apiFetch<{ url: string }>("/api/auth/google?platform=mobile");

export const disconnectGoogle = () =>
  apiFetch<{ disconnected: true }>("/api/auth/google", { method: "DELETE" });

// Podcasts
export const getPodcastFeeds = () =>
  apiFetch<{ feeds: PodcastFeed[] }>("/api/podcasts/feeds").then((d) => d.feeds);

export const createPodcastFeed = (rssUrl: string) =>
  apiFetch<{ feed: PodcastFeed }>("/api/podcasts/feeds", {
    method: "POST",
    body: JSON.stringify({ rssUrl }),
  }).then((d) => d.feed);

export const updatePodcastFeed = (id: string, settings: PodcastFeedSettings) =>
  apiFetch<{ feed: PodcastFeed }>(`/api/podcasts/feeds/${id}`, {
    method: "PATCH",
    body: JSON.stringify(settings),
  }).then((d) => d.feed);

export const deletePodcastFeed = (id: string) =>
  apiFetch<{ deleted: true }>(`/api/podcasts/feeds/${id}`, { method: "DELETE" });

export const getPodcastEpisodes = (feedId: string, status?: string) => {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return apiFetch<{ episodes: PodcastEpisode[] }>(
    `/api/podcasts/feeds/${feedId}/episodes${qs}`,
  ).then((d) => d.episodes);
};

export const refreshPodcastFeed = (feedId: string) =>
  apiFetch<void>(`/api/podcasts/feeds/${feedId}/refresh`, { method: "POST" });

export const queuePodcastEpisode = (episodeId: string) =>
  apiFetch<{ episode: PodcastEpisode }>(`/api/podcasts/episodes/${episodeId}/queue`, {
    method: "POST",
  }).then((d) => d.episode);

export const skipPodcastEpisode = (episodeId: string) =>
  apiFetch<{ episode: PodcastEpisode }>(`/api/podcasts/episodes/${episodeId}/skip`, {
    method: "POST",
  }).then((d) => d.episode);

// Account maps (ADR 0078)
/** Who the account is, and what mapping it with this scope would read and cost. */
export const previewMap = (source: string, scope?: MapScope) =>
  apiFetch<{ preview: MapPreview }>(API_ROUTES.MAPS.PREVIEW, {
    method: "POST",
    body: JSON.stringify(scope ? { source, scope } : { source }),
  });

export const startMap = (body: StartMapRequest) =>
  apiFetch<{ map: AccountMap }>(API_ROUTES.MAPS.LIST, {
    method: "POST",
    body: JSON.stringify(body),
  });

export const getMaps = () => apiFetch<{ maps: AccountMap[] }>(API_ROUTES.MAPS.LIST);

/** The map, and the startWith items of all its ideas. */
export const getMap = (id: string) =>
  apiFetch<{
    map: AccountMap;
    items: MapItem[];
    /** What checks found lately, newest first. Missing from an older server. */
    latest?: MapItem[];
    checks?: CreatorChecks;
  }>(API_ROUTES.MAPS.ITEM(id));

/** Check a creator for new posts, or stop. `checking`: one check has started now. */
export const followCreator = (id: string, followed: boolean) =>
  apiFetch<{ map: AccountMap; checking?: boolean }>(API_ROUTES.MAPS.ITEM(id), {
    method: "PATCH",
    body: JSON.stringify({ followed }),
  });

/** The creator was opened: nothing from them is new any more. */
export const markCreatorSeen = (id: string) =>
  apiFetch<{ seen: boolean }>(API_ROUTES.MAPS.SEEN(id), { method: "POST" });

/** One idea, and all its items, best first. */
export const getMapIdea = (id: string, key: string) =>
  apiFetch<{ idea: MapIdea; items: MapItem[] }>(API_ROUTES.MAPS.IDEA(id, key));

export const deleteMap = (id: string) =>
  apiFetch<{ deleted: true }>(API_ROUTES.MAPS.ITEM(id), { method: "DELETE" });

/** The chat with a map so far, and every item its answers cite. */
export const getMapChat = (id: string) =>
  apiFetch<{ messages: MapChatMessage[]; items: MapItem[] }>(API_ROUTES.MAPS.CHAT(id));

/** Asks the map a question: the server keeps both turns and returns the answer and its sources. */
export const askMap = (id: string, question: string) =>
  apiFetch<{ message: MapChatMessage; items: MapItem[] }>(API_ROUTES.MAPS.CHAT(id), {
    method: "POST",
    body: JSON.stringify({ question }),
  });

export const clearMapChat = (id: string) =>
  apiFetch<{ cleared: true }>(API_ROUTES.MAPS.CHAT(id), { method: "DELETE" });

// Library topics
export const getTopics = () => apiFetch<LibraryTopics>(API_ROUTES.TOPICS.LIST);

export const refreshTopics = () =>
  apiFetch<{ status: "working" }>(API_ROUTES.TOPICS.REFRESH, { method: "POST" });

export const getTopic = (key: string) =>
  apiFetch<{ topic: LibraryTopic; clips: Summary[] }>(API_ROUTES.TOPICS.ITEM(key));

/** Writes a plan from the topic's clips, saved as a note clip. */
export const makeTopicPlan = (key: string) =>
  apiFetch<{ clip: Summary }>(API_ROUTES.TOPICS.PLAN(key), { method: "POST" });

// Auth (pre-login, no token)
export async function checkEmail(email: string): Promise<CheckEmailResponse> {
  const res = await fetch(`${API_URL}/api/auth/check-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (res.status === 429) throw new Error("Too many attempts — try again in a moment.");
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `API error ${res.status}`);
  }
  return res.json();
}
