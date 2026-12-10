import { API_ROUTES } from "@cliphy/shared";
import type {
  QueueAddRequest,
  QueueAddResponse,
  SummaryResponse,
  UsageResponse,
  Summary,
  ChatMessage,
  ChatResponse,
  TagsResponse,
  AutoTagSuggestion,
  BulkAutoTagResponse,
  Subscription,
  SubscriptionCreateRequest,
  SubscriptionUpdateRequest,
  GoogleConnectionStatus,
  ClipAddRequest,
  ClipAddResponse,
} from "@cliphy/shared";
import { supabase } from "./supabase";

const API_URL = (import.meta.env.VITE_API_URL as string) ?? "";

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

export class ProRequiredError extends Error {
  readonly code = "pro_required" as const;
  readonly feature: string;
  readonly upgradeUrl: string;

  constructor(body: { error: string; feature: string; upgrade_url: string }) {
    super(body.error);
    this.name = "ProRequiredError";
    this.feature = body.feature;
    this.upgradeUrl = body.upgrade_url;
  }
}

/** Non-auth, non-pro_required API failure; keeps the server's `code` (e.g. "TAG_LIMIT"). */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function isTagLimitError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "TAG_LIMIT";
}

async function getToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await getToken();

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));

    if (res.status === 401) {
      throw new AuthError(body.error || "Session expired");
    }
    if (res.status === 402 && body.code === "pro_required") {
      throw new ProRequiredError(body);
    }
    throw new ApiError(body.error || `Request failed: ${res.status}`, res.status, body.code);
  }

  return res.json();
}

// Auth
export async function getUser() {
  return request<{ user: { email: string; plan: string } }>(API_ROUTES.AUTH.ME);
}

// Queue
export async function addToQueue(body: QueueAddRequest) {
  return request<QueueAddResponse>(API_ROUTES.QUEUE.ADD, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function getQueue() {
  return request<{ items: Summary[] }>(API_ROUTES.QUEUE.LIST);
}

export async function deleteQueueItem(id: string) {
  return request<{ deleted: true }>(API_ROUTES.QUEUE.ITEM(id), { method: "DELETE" });
}

export async function retryQueueItem(id: string) {
  return request<{ summary: Summary }>(API_ROUTES.QUEUE.RETRY(id), { method: "POST" });
}

// Summaries
export async function getSummaries(tag?: string) {
  const url = tag
    ? `${API_ROUTES.SUMMARIES.LIST}?tag=${encodeURIComponent(tag)}`
    : API_ROUTES.SUMMARIES.LIST;
  return request<{ summaries: Summary[] }>(url);
}

export async function getSummary(id: string) {
  return request<SummaryResponse>(API_ROUTES.SUMMARIES.ITEM(id));
}

export async function deleteSummary(id: string) {
  return request<{ deleted: true }>(API_ROUTES.SUMMARIES.ITEM(id), { method: "DELETE" });
}

export async function updateSummaryTags(id: string, tags: string[]) {
  return request<TagsResponse & { suggestedTags: string[] }>(API_ROUTES.SUMMARIES.TAGS(id), {
    method: "PATCH",
    body: JSON.stringify({ tags }),
  });
}

export async function dismissSuggestedTag(id: string, tag: string) {
  return request<{ suggestedTags: string[] }>(API_ROUTES.SUMMARIES.SUGGESTED_TAG(id, tag), {
    method: "DELETE",
  });
}

export async function updateSummaryNotes(id: string, notes: string) {
  return request<SummaryResponse>(API_ROUTES.SUMMARIES.NOTES(id), {
    method: "PATCH",
    body: JSON.stringify({ notes }),
  });
}

export async function getAllTags() {
  return request<TagsResponse>(API_ROUTES.TAGS.LIST);
}

export async function autoTagSummary(id: string) {
  return request<AutoTagSuggestion>(API_ROUTES.SUMMARIES.AUTO_TAG(id), { method: "POST" });
}

export async function autoTagBulk(summaryIds: string[]) {
  return request<BulkAutoTagResponse>(API_ROUTES.SUMMARIES.AUTO_TAG_BULK, {
    method: "POST",
    body: JSON.stringify({ summaryIds }),
  });
}

// Usage
export async function getUsage() {
  return request<UsageResponse>(API_ROUTES.USAGE.INFO);
}

// Billing
export async function createCheckout() {
  return request<{ url: string }>(API_ROUTES.BILLING.CHECKOUT, { method: "POST" });
}

export async function createPortal() {
  return request<{ url: string }>(API_ROUTES.BILLING.PORTAL, { method: "POST" });
}

// Chat
export async function chatWithSummary(id: string, messages: ChatMessage[]) {
  return request<ChatResponse>(API_ROUTES.SUMMARIES.CHAT(id), {
    method: "POST",
    body: JSON.stringify({ messages }),
  });
}

// Subscriptions
export async function getSubscriptions() {
  return request<{ subscriptions: Subscription[] }>(API_ROUTES.SUBSCRIPTIONS.LIST);
}

export async function createSubscription(body: SubscriptionCreateRequest) {
  return request<{ subscription: Subscription }>(API_ROUTES.SUBSCRIPTIONS.ADD, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateSubscription(id: string, body: SubscriptionUpdateRequest) {
  return request<{ subscription: Subscription }>(API_ROUTES.SUBSCRIPTIONS.ITEM(id), {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function deleteSubscription(id: string) {
  return request<{ deleted: true }>(API_ROUTES.SUBSCRIPTIONS.ITEM(id), { method: "DELETE" });
}

// Clips
export async function addClip(body: ClipAddRequest) {
  return request<ClipAddResponse>(API_ROUTES.CLIPS.ADD, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// Google OAuth
export async function getGoogleStatus() {
  return request<GoogleConnectionStatus>(API_ROUTES.AUTH_GOOGLE.STATUS);
}

export async function getGoogleConnectUrl() {
  return request<{ url: string }>(API_ROUTES.AUTH_GOOGLE.CONNECT);
}

export async function disconnectGoogle() {
  return request<{ disconnected: true }>(API_ROUTES.AUTH_GOOGLE.DISCONNECT, { method: "DELETE" });
}

export const listCreatorResearch = () =>
  request<{ dossiers: import("@cliphy/shared").CreatorDossier[] }>("/api/creators");
export const startCreatorResearch = (platform: "x" | "youtube", handle: string) =>
  request<{ dossier: import("@cliphy/shared").CreatorDossier }>("/api/creators", {
    method: "POST",
    body: JSON.stringify({ platform, handle }),
  });
export const getCreatorResearch = (id: string, offset = 0) =>
  request<{
    dossier: import("@cliphy/shared").CreatorDossier;
    sources: import("@cliphy/shared").CreatorSource[];
    nextOffset: number | null;
  }>(`/api/creators/${encodeURIComponent(id)}?offset=${offset}`);
export const askCreatorResearch = (
  id: string,
  question: string,
  history: { question: string; answer: string }[] = [],
) =>
  request<{ answer: string; sources: { url: string; title: string }[] }>(
    `/api/creators/${encodeURIComponent(id)}/chat`,
    { method: "POST", body: JSON.stringify({ question, history: history.slice(-6) }) },
  );
export const getReviewQueue = () =>
  request<{ items: ReturnType<typeof import("@cliphy/shared").reviewQueue>; considered: number }>(
    "/api/review",
  );
export const saveReview = (id: string, state: "planned" | "done" | "later", nextStep: string) =>
  request<{ ok: boolean }>(`/api/review/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ state, nextStep }),
  });
