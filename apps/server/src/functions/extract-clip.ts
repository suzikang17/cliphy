import { isRedditThread, redditId } from "@cliphy/shared";
import { cut } from "../lib/cut.js";
import { NonRetriableError } from "../lib/job-errors.js";
import { jobs } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";
import { logger } from "../lib/logger.js";
import { extractWebClip } from "../services/extractors/web.js";
import { fetchThread, redditFields } from "../services/extractors/reddit.js";
import { extractTweetClip } from "../services/extractors/tweet.js";
import { readTweetPhotos } from "../services/tweetPhotos.js";

const log = logger.child({ fn: "extract-clip" });

// Fetching a saved article or post, after the save has already answered.
//
// POST /clips stores the bare link (status "processing", the address as its
// title) and returns at once; this reads the page and fills the clip in.
// The summary, tags and category follow in embed-clip, which already reads
// any web or tweet clip that arrives without them.

/** What reading the page adds to the clip's row. */
export async function extractedFields(
  sourceType: string,
  url: string,
): Promise<Record<string, unknown>> {
  if (sourceType === "tweet") {
    const tw = await extractTweetClip(url);
    const mediaText = await readTweetPhotos(tw.media);
    return {
      video_title: `${tw.author.name} (@${tw.author.handle})`,
      author: tw.author.handle,
      content: tw.text,
      excerpt: cut(tw.text, 200),
      hero_image_url: tw.heroImageUrl ?? null,
      published_at: tw.publishedAt ?? null,
      source_metadata: {
        handle: tw.author.handle,
        avatarUrl: tw.author.avatarUrl,
        media: tw.media,
        quotedTweet: tw.quotedTweet,
        threadTweetIds: tw.threadTweetIds,
        threadTruncated: tw.threadTruncated,
        likeCount: tw.likeCount,
        retweetCount: tw.retweetCount,
        ...(tw.article ? { article: tw.article } : {}),
        ...(mediaText ? { mediaText } : {}),
      },
    };
  }
  if (isRedditThread(url)) return redditFields(await fetchThread(url));
  const web = await extractWebClip(url);
  return {
    video_title: web.title,
    content: web.content || null,
    excerpt: web.excerpt ?? null,
    hero_image_url: web.heroImageUrl ?? null,
    source_metadata: {
      siteName: web.siteName,
      faviconUrl: web.faviconUrl,
      readingTimeMin: web.readingTimeMin,
      kind: web.kind,
    },
  };
}

/** Reddit threads read for one person in a day: each costs about ten cents. */
export const REDDIT_A_DAY = 30;

async function checkRedditLimit(userId: string): Promise<void> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const { count } = await supabase
    .from("clips")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("source_type", "web")
    .like("source_url", "https://%redd%it%")
    // Saved, or opened from a map: what a map only found cost nothing to read here.
    .or(
      `saved_at.gte.${dayAgo},and(saved_at.is.null,summary_json.not.is.null,updated_at.gte.${dayAgo})`,
    );
  if ((count ?? 0) > REDDIT_A_DAY)
    throw new NonRetriableError(`${REDDIT_A_DAY} Reddit threads a day is the most. Try tomorrow.`);
}

/**
 * Read a waiting clip's page and fill the clip in. "skipped" when the clip
 * is no longer waiting (deleted and re-saved, or filled in already).
 *
 * `keep`: a map's post, whose text is already on the clip. Only what was read
 * replaces it, and the clip stays "processing" until embed-clip has written
 * its summary, so opening it again meanwhile starts nothing.
 */
export async function extractAndStore(
  clipId: string,
  keep = false,
): Promise<"completed" | "skipped"> {
  const { data, error } = await supabase
    .from("clips")
    .select("id, user_id, source_type, source_url, status")
    .eq("id", clipId)
    .single();
  if (error || !data) throw new Error(`Extract: clip ${clipId} not found: ${error?.message}`);
  const clip = data as {
    user_id: string;
    source_type: string;
    source_url: string | null;
    status: string;
  };
  if (clip.status !== "processing" || !clip.source_url) return "skipped";

  // One comment, from a map: its words are all there is, and only want a summary.
  if (keep && redditId(clip.source_url)?.startsWith("t1_")) return "completed";
  if (isRedditThread(clip.source_url)) await checkRedditLimit(clip.user_id);
  const fields = await extractedFields(clip.source_type, clip.source_url);
  const found = Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== null && v !== ""),
  );
  const { error: writeError } = await supabase
    .from("clips")
    .update(keep ? found : { ...fields, status: "completed" })
    .eq("id", clipId)
    .eq("status", "processing");
  if (writeError) throw new Error(`Extract: failed to write ${clipId}: ${writeError.message}`);
  return "completed";
}

/**
 * Ask for the summary. `finish`: that job also marks the clip completed.
 * `again`: it has one, which the new one replaces.
 */
const requestEmbed = (clipId: string, finish: boolean, again = false) =>
  jobs.send({
    name: "clip/embed.requested",
    data: { clipId, ...(finish && { finish: true }), ...(again && { again: true }) },
  });

export const extractClip = jobs.define(
  {
    id: "extract-clip",
    retries: 2,
    triggers: [{ event: "clip/extract.requested" }],
    // Every try failed: the clip stays, as the bare link, marked failed.
    onFailure: async ({ event }) => {
      const { clipId, keep, again } = event.data.event.data as {
        clipId: string;
        keep?: boolean;
        again?: boolean;
      };
      if (keep) {
        // The text the map found stays, and is what gets summarized.
        await requestEmbed(clipId, true, again);
        log.warn("Extraction failed, text kept", { clipId, error: event.data.error.message });
        return;
      }
      await supabase
        .from("clips")
        .update({
          status: "failed",
          error_message: event.data.error.message || "Extraction failed",
        })
        .eq("id", clipId)
        .eq("status", "processing");
      log.warn("Extraction failed", { clipId, error: event.data.error.message });
    },
  },
  async ({ event, step }) => {
    const {
      clipId,
      keep = false,
      again = false,
    } = event.data as { clipId: string; keep?: boolean; again?: boolean };

    // Read and write in one step: an article's text is too much to pass
    // between steps, and a retry should read the page again anyway.
    const outcome = await step.run("extract", () => extractAndStore(clipId, keep));

    if (outcome === "completed") {
      await step.run("request-embed", () => requestEmbed(clipId, keep, again));
    }

    log.info("Extract clip done", { clipId, outcome });
    return { clipId, status: outcome };
  },
);

/** A saved link still unread after this long is read by the sweep instead. */
export const STUCK_AFTER_MS = 10 * 60_000;

// The safety net: an article or post still waiting ten minutes after it was
// last touched (saved, or opened from a map long after the map found it) is
// read here, directly, whatever kept extract-clip from reading it. One that
// cannot be read is marked failed with the reason, so it is tried once by the
// sweep and never again. One that already has its text keeps it, and goes on
// to its summary.
export const sweepStuckExtracts = jobs.define(
  { id: "sweep-stuck-extracts", triggers: [{ cron: "*/10 * * * *" }] },
  async ({ step }) => {
    const stuck = await step.run("find-stuck", async () => {
      const { data, error } = await supabase
        .from("clips")
        .select("id, content")
        .eq("status", "processing")
        .in("source_type", ["web", "tweet"])
        .is("deleted_at", null)
        .lt("updated_at", new Date(Date.now() - STUCK_AFTER_MS).toISOString())
        .order("updated_at", { ascending: true })
        .limit(10);
      if (error) throw new Error(`Sweep: could not list waiting clips: ${error.message}`);
      return (data ?? []).map((r) => ({ clipId: r.id as string, keep: r.content != null }));
    });

    let read = 0;
    let failed = 0;
    for (const { clipId, keep } of stuck) {
      const outcome = await step.run(`read-${clipId}`, async () => {
        try {
          return await extractAndStore(clipId, keep);
        } catch (err) {
          const message = err instanceof Error ? err.message : "Extraction failed";
          if (keep) {
            log.warn("Extraction failed, text kept", { clipId, error: message });
            return "completed" as const;
          }
          await supabase
            .from("clips")
            .update({ status: "failed", error_message: message || "Extraction failed" })
            .eq("id", clipId)
            .eq("status", "processing");
          return "failed" as const;
        }
      });
      if (outcome === "completed") {
        read++;
        await step.run(`embed-${clipId}`, () => requestEmbed(clipId, keep));
      } else if (outcome === "failed") failed++;
    }
    if (stuck.length) log.warn("Swept waiting clips", { found: stuck.length, read, failed });
    return { found: stuck.length, read, failed };
  },
);
