// Local development server (`pnpm dev:server`). Production is the Cloudflare
// Worker (src/worker.ts); here background jobs run in this process.
import "./lib/env.js";
import { serve } from "@hono/node-server";
import app from "./app.js";
import { setJobRunner } from "./lib/jobs.js";
import { inlineRunner } from "./lib/job-runners/inline.js";
import { logger } from "./lib/logger.js";

setJobRunner(inlineRunner());

const port = 3001;
logger.info("Server running", { port });
serve({ fetch: app.fetch, port });
