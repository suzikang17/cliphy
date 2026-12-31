/**
 * Account maps (an X account's posts or a YouTube channel's videos, grouped
 * by idea) and Library topics (your own clips, grouped the same way).
 * ADR 0078.
 */

export type MapPlatform = "x" | "youtube" | "reddit";

/** queued → fetching (posts or videos) → reading (transcripts, videos only) → grouping → ready. */
export type MapStatus = "queued" | "fetching" | "reading" | "grouping" | "ready" | "failed";

/** How much of the account to map. `count` null means everything, up to MAP_MAX_ITEMS. */
export type MapScope = { mode: "latest"; count: number | null } | { mode: "since"; since: string };

/** Choices offered when starting a map. */
export const MAP_COUNTS = [50, 100, 250] as const;
/** The most items one map reads ("All" stops here). */
export const MAP_MAX_ITEMS = 1000;

export interface MapIdea {
  /** Stable within the map, e.g. "i1". */
  key: string;
  title: string;
  /** One line: the idea in a sentence. */
  point: string;
  mainPoints: string[];
  itemCount: number;
  /** Off the account's thesis (news commentary, personal posts): shown apart. */
  aside: boolean;
  /** What to read or watch first, with why. Ids are MapItem ids. */
  startWith: { id: string; why: string }[];
  /** A prompt to apply the idea, with [square brackets] for what the reader fills in. */
  tryIt: string | null;
}

export interface AccountMap {
  id: string;
  platform: MapPlatform;
  handle: string;
  name: string | null;
  avatarUrl: string | null;
  url: string;
  scope: MapScope;
  skipReplies: boolean;
  status: MapStatus;
  /** A short line on where a running map is, e.g. "Reading 40 of 100 transcripts". */
  progress: string | null;
  error: string | null;
  itemCount: number;
  /** Re-uploads and repeats counted once. */
  duplicateCount: number;
  thesis: string | null;
  ideas: MapIdea[];
  createdAt: string;
  readyAt: string | null;
  /** Checked for new posts (ADR 0083). */
  followed: boolean;
  /** The last finished check; null before the first. */
  checkedAt: string | null;
  /** Found by checks since the creator was last opened. */
  newCount: number;
}

/** How often followed creators are checked for new posts. */
export const CREATOR_CHECKS = ["daily", "weekly", "off"] as const;
export type CreatorChecks = (typeof CREATOR_CHECKS)[number];

export interface MapItem {
  /** Tweet id, YouTube video id, or Reddit's own (t3_… a post, t1_… a comment). */
  id: string;
  /** "post" and "comment" are Reddit's. */
  kind: "tweet" | "video" | "post" | "comment";
  url: string;
  /** A video's or Reddit post's title, or "Comment on “…”"; null for tweets. */
  title: string | null;
  /** Tweet text, or the video's short summary. */
  text: string;
  publishedAt: string | null;
  likes: number | null;
  views: number | null;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  ideaKey: string | null;
  /** Its clip, to open on the clip page. Missing on maps made before items were clips. */
  clipId?: string;
  /** Whether that clip is saved to the Library. */
  saved?: boolean;
  /** Found by a check since the creator was last opened. */
  isNew?: true;
}

/** What starting a map would read and cost, before it starts. */
export interface MapPreview {
  platform: MapPlatform;
  handle: string;
  url: string;
  name: string | null;
  avatarUrl: string | null;
  /** The account's total posts or videos, when known. */
  total: number | null;
  estimate: { items: number; usd: number; minutes: number };
}

export interface StartMapRequest {
  /** An X profile, YouTube channel or Reddit user: URL, @handle, u/name, or handle. */
  source: string;
  scope: MapScope;
  /** X only: leave out replies and retweets. Default true. */
  skipReplies?: boolean;
}

export interface LibraryTopic {
  key: string;
  title: string;
  /** What your clips on this say, in two or three sentences. */
  summary: string;
  agree: string | null;
  differ: string | null;
  clipIds: string[];
  clipCount: number;
  /** Clips saved in the last 30 days. */
  newCount: number;
  lessonCount: number;
}

export interface LibraryTopics {
  status: "none" | "working" | "ready" | "failed";
  topics: LibraryTopic[];
  refreshedAt: string | null;
  error: string | null;
}

/** One turn of a chat with a map's account. */
export interface MapChatMessage {
  role: "user" | "assistant";
  /** Assistant answers mark sources as [1], [2]… matching `sourceIds` (1-based). */
  text: string;
  /** MapItem ids the answer drew on, in the order of its [n] marks. */
  sourceIds: string[];
  at: string;
}

/** Questions a person can ask one map in a day. */
export const MAP_CHAT_PER_DAY = 50;
