import { cut } from "../lib/cut.js";
import { logger } from "../lib/logger.js";
import { fetchViaProxy } from "../lib/proxy.js";

export const MAX_TRANSCRIPT_LENGTH = 250_000;

// Non-speech markers YouTube inserts into auto-generated captions
const NON_SPEECH_PATTERN = /\[.*?\]/g;

// HTML entities that appear in YouTube caption text
const NAMED_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};
const ENTITY_PATTERN = /&(?:amp|lt|gt|quot|apos|#\d+);/g;

const INNERTUBE_PLAYER_URL = "https://www.youtube.com/youtubei/v1/player";
const ANDROID_CLIENT_CONTEXT = {
  client: {
    clientName: "ANDROID",
    clientVersion: "20.10.38",
    hl: "en",
  },
};

export class TranscriptNotAvailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TranscriptNotAvailableError";
  }
}

/**
 * YouTube asked us to sign in to prove we are not a bot. That is about the
 * address the request left from, not the video: the relay leaves from a new
 * address each time, so asking again usually works. Never a final answer.
 */
export class YouTubeBotCheckError extends Error {
  constructor() {
    super("YouTube asked to confirm this is not a bot; trying again.");
    this.name = "YouTubeBotCheckError";
  }
}

/** How many times one caption fetch asks YouTube before handing the retry to the job. */
export const BOT_CHECK_TRIES = 3;

/**
 * A sign-in wall that is about who is asking (the bot check) rather than the
 * video. Age-restricted and members-only videos ask to sign in too, with
 * their own reason, and stay unavailable however often we ask.
 */
export function isBotCheck(status?: { status?: string; reason?: string }): boolean {
  if (status?.status !== "LOGIN_REQUIRED") return false;
  return !/\b(age|members?)\b/i.test(status.reason ?? "");
}

export function decodeHtmlEntities(text: string): string {
  // Run twice to handle double-encoded entities (e.g. &amp;#39; → &#39; → ')
  const decode = (s: string) =>
    s.replace(ENTITY_PATTERN, (match) => {
      if (match.startsWith("&#")) {
        const code = parseInt(match.slice(2, -1), 10);
        return String.fromCharCode(code);
      }
      return NAMED_ENTITIES[match] ?? match;
    });
  return decode(decode(text));
}

export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  /** "asr" for captions YouTube made from the speech itself. */
  kind?: string;
}

interface PlayerResponse {
  playabilityStatus?: { status: string; reason?: string };
  videoDetails?: { title?: string; author?: string; lengthSeconds?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: CaptionTrack[];
    };
  };
}

interface PlayerResult {
  tracks: CaptionTrack[];
  title: string | null;
  channel: string | null;
  durationSeconds: number | null;
}

/** Fetch caption tracks via InnerTube Player API (ANDROID client, no auth needed). */
async function fetchCaptionTracks(videoId: string, signal?: AbortSignal): Promise<PlayerResult> {
  for (let tryNo = 1; ; tryNo++) {
    const data = await askPlayer(videoId, signal);
    if (isBotCheck(data.playabilityStatus)) {
      if (tryNo < BOT_CHECK_TRIES) continue;
      throw new YouTubeBotCheckError();
    }
    return captionTracksOf(data);
  }
}

async function askPlayer(videoId: string, signal?: AbortSignal): Promise<PlayerResponse> {
  const res = await fetchViaProxy(INNERTUBE_PLAYER_URL, {
    method: "POST",
    ...(signal && { signal }),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      context: ANDROID_CLIENT_CONTEXT,
      videoId,
    }),
  });

  if (!res.ok) {
    throw new Error(`InnerTube player API returned ${res.status}`);
  }

  const data = (await res.json()) as PlayerResponse;

  logger.info("Caption tracks fetched", {
    videoId,
    status: data.playabilityStatus?.status,
    hasCaptions: !!data.captions,
    tracks: data.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length ?? 0,
    relay: !!process.env.PROXY_RELAY_URL,
  });
  return data;
}

function captionTracksOf(data: PlayerResponse): PlayerResult {
  if (data.playabilityStatus?.status === "ERROR") {
    throw new TranscriptNotAvailableError("This video is unavailable or private.");
  }

  const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!tracks || tracks.length === 0) {
    throw new TranscriptNotAvailableError("This video doesn't have captions available.");
  }

  const durationSeconds = data.videoDetails?.lengthSeconds
    ? parseInt(data.videoDetails.lengthSeconds, 10)
    : null;

  const title = data.videoDetails?.title ?? null;
  const channel = data.videoDetails?.author ?? null;

  return { tracks, title, channel, durationSeconds };
}

/**
 * Pick the track to read. YouTube's list is in no reliable order (videos with
 * many translations can list Arabic first), and with AI-dubbed audio even the
 * auto-generated ("asr") track can be in a dubbed language. So: a written
 * track in the reader's language, then an auto one in it, then the auto
 * track (the speech), then the first.
 */
export function pickTrack(tracks: CaptionTrack[], preferred = "en"): CaptionTrack {
  const base = (code: string) => code.toLowerCase().split("-")[0];
  const inPreferred = tracks.filter((t) => base(t.languageCode) === base(preferred));
  return (
    inPreferred.find((t) => t.kind !== "asr") ??
    inPreferred[0] ??
    tracks.find((t) => t.kind === "asr") ??
    tracks[0]
  );
}

export interface TimedSegment {
  timeMs: number;
  text: string;
}

/** Format milliseconds as M:SS or H:MM:SS. */
export function formatTimestamp(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Parse timedtext XML into timed segments (srv3 or srv1 format). */
export function parseTimedTextXml(xml: string): TimedSegment[] {
  const segments: TimedSegment[] = [];

  // Try srv3 format first (<p> with <s> children)
  const pTags = xml.match(/<p [^>]*>[\s\S]*?<\/p>/g);
  if (pTags) {
    for (const p of pTags) {
      const timeMatch = p.match(/t="(\d+)"/);
      const timeMs = timeMatch ? parseInt(timeMatch[1], 10) : 0;
      const sTags = p.match(/<s[^>]*>([\s\S]*?)<\/s>/g);
      if (sTags) {
        const text = sTags.map((s) => s.replace(/<\/?s[^>]*>/g, "")).join("");
        if (text.trim()) segments.push({ timeMs, text: text.trim() });
      } else {
        const inner = p.replace(/<\/?p[^>]*>/g, "").trim();
        if (inner) segments.push({ timeMs, text: inner });
      }
    }
  }

  // Fallback: srv1 format (<text> tags)
  if (segments.length === 0) {
    const textTags = xml.match(/<text[^>]*>([\s\S]*?)<\/text>/g);
    if (textTags) {
      for (const tag of textTags) {
        const startMatch = tag.match(/start="([\d.]+)"/);
        const timeMs = startMatch ? Math.floor(parseFloat(startMatch[1]) * 1000) : 0;
        const inner = tag.replace(/<\/?text[^>]*>/g, "").trim();
        if (inner) segments.push({ timeMs, text: inner });
      }
    }
  }

  return segments;
}

/** Fetch and parse timedtext XML (srv3 format: <p> tags with <s> children). */
async function fetchTimedText(track: CaptionTrack, signal?: AbortSignal): Promise<TimedSegment[]> {
  const url = `${track.baseUrl}&fmt=srv1`;
  const res = signal ? await fetchViaProxy(url, { signal }) : await fetchViaProxy(url);

  if (!res.ok) {
    throw new Error(`Timedtext fetch failed: ${res.status}`);
  }

  const xml = await res.text();
  return parseTimedTextXml(xml);
}

// Zero-width and invisible Unicode characters used in prompt injection
// eslint-disable-next-line no-misleading-character-class
const ZERO_WIDTH_CHARS = /[\u200B\u200C\u200D\u2060\uFEFF]/g;

// Prompt injection patterns — case-insensitive, matches common attack vectors
const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /ignore\s+(all\s+)?above\s+instructions/gi,
  /disregard\s+(all\s+)?previous/gi,
  /you\s+are\s+now\s+/gi,
  /new\s+instructions?:/gi,
  /^system\s*:/gim,
  /^assistant\s*:/gim,
  /^user\s*:/gim,
  /\[INST\]/gi,
  /\[\/INST\]/gi,
  /<\|im_start\|>/gi,
  /<\|im_end\|>/gi,
];

/** Strip prompt injection patterns and invisible characters from transcript text. */
export function sanitizeTranscript(text: string): string {
  let cleaned = text.replace(ZERO_WIDTH_CHARS, "");
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, "");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

/** Assemble timed segments into a transcript string with periodic [M:SS] markers. */
export function assembleTranscript(segments: TimedSegment[]): string {
  const CHUNK_INTERVAL_MS = 30_000;
  const lines: string[] = [];
  let lastTimestamp = -CHUNK_INTERVAL_MS; // force first timestamp

  for (const seg of segments) {
    const text = decodeHtmlEntities(seg.text).replace(NON_SPEECH_PATTERN, "").trim();
    if (text.length === 0) continue;

    if (seg.timeMs - lastTimestamp >= CHUNK_INTERVAL_MS) {
      lines.push(`\n[${formatTimestamp(seg.timeMs)}] ${text}`);
      lastTimestamp = seg.timeMs;
    } else {
      lines.push(text);
    }
  }

  return lines.join(" ").replace(/\s+/g, " ").trim();
}

export interface TranscriptResult {
  text: string;
  truncated: boolean;
  title: string | null;
  channel: string | null;
  durationSeconds: number | null;
  language: string;
}

export async function fetchTranscript(
  videoId: string,
  options: { signal?: AbortSignal; language?: string } = {},
): Promise<TranscriptResult> {
  const { tracks, title, channel, durationSeconds } = await fetchCaptionTracks(
    videoId,
    options.signal,
  );
  const track = pickTrack(tracks, options.language);
  const segments = await fetchTimedText(track, options.signal);

  const transcript = assembleTranscript(segments);

  if (transcript.length === 0) {
    throw new TranscriptNotAvailableError("Transcript is empty after cleaning.");
  }

  let truncated = false;
  let text = transcript;
  if (text.length > MAX_TRANSCRIPT_LENGTH) {
    text = cut(text, MAX_TRANSCRIPT_LENGTH);
    truncated = true;
  }

  return {
    text: sanitizeTranscript(text),
    truncated,
    title,
    channel,
    durationSeconds,
    language: track.languageCode,
  };
}
