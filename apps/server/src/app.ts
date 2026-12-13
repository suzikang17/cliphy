import { reviewRoutes } from "./routes/review.js";
import { creatorRoutes } from "./routes/creators.js";
import { researchCreator } from "./functions/research-creator.js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger as honoLogger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { serve } from "inngest/hono";
import { setJobRunner } from "./lib/jobs.js";
import { inlineRunner } from "./lib/job-runners/inline.js";
import { inngestClient, inngestFunctions, inngestRunner } from "./lib/job-runners/inngest.js";
import type { AppEnv } from "./env.js";
import { logger } from "./lib/logger.js";
import { Sentry } from "./lib/sentry.js";
import { summarizeVideo } from "./functions/summarize-video.js";
import { embedClip } from "./functions/embed-clip.js";
import {
  pollSubscriptionsCron,
  processPlaylistDiscovery,
  processSubscriptionPoll,
} from "./functions/poll-subscriptions.js";
import { mcpRoutes } from "./routes/mcp.js";
import { originAllowed } from "./lib/origin.js";
import { authRoutes } from "./routes/auth.js";
import { authGoogleRoutes } from "./routes/auth-google.js";
import { subscriptionRoutes } from "./routes/subscriptions.js";
import { queueRoutes } from "./routes/queue.js";
import { summaryRoutes } from "./routes/summaries.js";
import { usageRoutes } from "./routes/usage.js";
import { billingRoutes } from "./routes/billing.js";
import { adminRoutes } from "./routes/admin/index.js";
import { deviceRoutes } from "./routes/devices.js";
import { settingsRoutes } from "./routes/settings.js";
import { trackSaves } from "./lib/analytics.js";
import { digestRoutes } from "./routes/digest.js";
import { apiKeyRoutes } from "./routes/api-keys.js";
import { clipsRoutes } from "./routes/clips.js";
import { pinsRoutes } from "./routes/pins.js";
import { notesRoutes } from "./routes/notes.js";
import { podcastRoutes } from "./routes/podcasts.js";
import { tabsRoutes } from "./routes/tabs.js";
import { trailRoutes } from "./routes/trail.js";
import { coachRoutes } from "./routes/coach/index.js";
import { pairRoutes } from "./routes/pair.js";
import { chatReply, learnJob } from "./functions/coachChat.js";
import { checkIns } from "./functions/coachCheckins.js";
import { sweepRunsJob } from "./functions/coachRuns.js";
import { fireReminders, reconcileReminders, weeklyReview } from "./functions/coachReminders.js";
import { purgeTrailCron } from "./functions/purge-trail.js";
import { pollPodcastFeedsCron, processPodcastFeedPoll } from "./functions/pollPodcastFeeds.js";
import { transcribePodcastEpisode } from "./functions/transcribePodcastEpisode.js";
import { transcribeVoiceNote } from "./functions/transcribeVoiceNote.js";
import { visionClip } from "./functions/visionClip.js";
import { extractClip, sweepStuckExtracts } from "./functions/extract-clip.js";
import { buildDigest, weeklyDigestCron } from "./functions/digest.js";
import { processBundle, reprocessBundle, sweepBundles } from "./functions/processBundle.js";

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

if (ALLOWED_ORIGINS.length === 0 && process.env.NODE_ENV !== "development") {
  throw new Error("ALLOWED_ORIGINS must be set in non-development environments");
}

const app = new Hono<AppEnv>().basePath("/api");

const isAdminRoute = (path: string) => path.startsWith("/api/admin");

app.use("*", honoLogger());
app.use("*", async (c, next) => {
  if (isAdminRoute(c.req.path)) return next();
  return secureHeaders()(c, next);
});
app.use("*", async (c, next) => {
  if (isAdminRoute(c.req.path)) return next();
  if (!originAllowed(c.req.header("Origin"), c.req.header("Host"), ALLOWED_ORIGINS)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  return next();
});
app.use("*", async (c, next) => {
  if (isAdminRoute(c.req.path)) return next();
  return cors({
    origin: (origin) => {
      if (origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://"))
        return origin;
      return ALLOWED_ORIGINS.includes(origin) ? origin : "";
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    maxAge: 86400,
  })(c, next);
});

// Every save request is counted, stored or refused (ADR 0073).
app.use("*", trackSaves);

// Every background job (ADR 0074). Listed here so each module is loaded and
// its job declared before anything is sent.
const ALL_JOBS = [
  summarizeVideo,
  pollSubscriptionsCron,
  processSubscriptionPoll,
  processPlaylistDiscovery,
  embedClip,
  researchCreator,
  pollPodcastFeedsCron,
  processPodcastFeedPoll,
  transcribePodcastEpisode,
  transcribeVoiceNote,
  visionClip,
  extractClip,
  sweepStuckExtracts,
  weeklyDigestCron,
  buildDigest,
  purgeTrailCron,
  processBundle,
  reprocessBundle,
  sweepBundles,
  fireReminders,
  weeklyReview,
  reconcileReminders,
  chatReply,
  learnJob,
  checkIns,
  sweepRunsJob,
];

// Until the cutover to Cloudflare, production runs the jobs on Inngest.
// JOB_RUNNER=inline runs them in this process (local dev without Inngest).
setJobRunner(process.env.JOB_RUNNER === "inline" ? inlineRunner() : inngestRunner);

app.on(
  ["GET", "PUT", "POST"],
  "/inngest",
  serve({
    client: inngestClient,
    functions: inngestFunctions(ALL_JOBS),
    serveOrigin: process.env.INNGEST_SERVE_HOST || "https://api.cliphy.app",
    servePath: "/api/inngest",
  }),
);

app.route("/auth/google", authGoogleRoutes);
app.route("/auth", authRoutes);
app.route("/subscriptions", subscriptionRoutes);
app.route("/queue", queueRoutes);
app.route("/clips", clipsRoutes);
app.route("/pins", pinsRoutes);
app.route("/notes", notesRoutes);
app.route("/summaries", summaryRoutes);
app.route("/usage", usageRoutes);
app.route("/billing", billingRoutes);
app.route("/devices", deviceRoutes);
app.route("/admin", adminRoutes);
app.route("/settings", settingsRoutes);
app.route("/digest", digestRoutes);
app.route("/keys", apiKeyRoutes);
app.route("/podcasts", podcastRoutes);
app.route("/tabs", tabsRoutes);
app.route("/creators", creatorRoutes);
app.route("/review", reviewRoutes);
app.route("/trail", trailRoutes);
app.route("/coach", coachRoutes);
app.route("/mcp", mcpRoutes);
app.route("/pair", pairRoutes);

app.onError(async (err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }
  logger.error("Unhandled error", err);
  Sentry.captureException(err, {
    tags: { component: "hono", error_category: "unhandled" },
  });
  await Sentry.flush(2000);
  return c.json({ error: "Internal server error" }, 500);
});

app.get("/health", (c) => c.json({ status: "ok" }));

export default app;
