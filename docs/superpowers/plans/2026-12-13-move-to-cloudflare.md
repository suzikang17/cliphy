# Move to Cloudflare (ADR 0074)

Goal: site, API and every background job on one Cloudflare Worker; Vercel and
Inngest removed. Supabase (Postgres + Auth), Stripe, Anthropic, the devbox
transcription service stay.

Each phase ends with proof (tests + `wrangler dev` or a deployed check) and a
commit. Production keeps running on Vercel until phase 5.

## Phase 0 — Worker that runs the existing app (local)

Done 2026-12-13: `wrangler.jsonc`, `src/worker.ts`; `wrangler dev` serves
/api/health, auth, admin htmx. Sentry via `@sentry/core` (all Sentry packages
pinned to one version). sharp/undici aliased to stubs in the Worker: images
skip tiling there, exactly as on Vercel today, so Cloudflare Images is an
improvement for later, not a blocker. Proxy uses `PROXY_RELAY_URL` when set.

- `wrangler` dev dependency; `apps/server/wrangler.jsonc` (`nodejs_compat`,
  recent `compatibility_date` so `process.env` holds bindings).
- `src/worker.ts`: `fetch` → the Hono app; `scheduled`; Workflow + DO exports.
- Make the code Workers-safe:
  - `lib/sentry.ts`, `lib/logger.ts`: `@sentry/cloudflare`.
  - `routes/admin/index.ts`: `readFileSync` → imported text.
  - `lib/proxy.ts`: relay URL instead of undici `ProxyAgent` (phase 4 builds the relay).
  - `services/tiling.ts`, `processImage.ts`: Cloudflare Images binding instead of sharp.
  - htmx served from an import, not a copied file.
- Proof: unit tests pass; `wrangler dev` answers `/api/health` and an authed route.

## Phase 1 — Jobs off Inngest

Done first (2026-12-13): `lib/jobs.ts` is the interface every job uses
(`jobs.define`, `jobs.send`, `step.run`, `step.sleep`); runners in
`lib/job-runners/`: `inline` (tests, `JOB_RUNNER=inline` local dev) and a
temporary `inngest` runner so main keeps deploying to Vercel unchanged. Cloudflare runner done 2026-12-13 (`lib/job-runners/cloudflare.ts`,
`src/worker/jobs.ts`): one `JobWorkflow` per run, a `JobGate` Durable Object
per key for concurrency (lease semaphore) and debounce (alarm), cron
triggers in wrangler.jsonc. Proven locally: the \*/10 cron swept a stuck
tweet, read it, wrote it back, and started the embed Workflow.

- `lib/jobs.ts`: `createFunction(config, handler)`, `send(event | events)`,
  `step.run` → `step.do` with the function's retries; `onFailure` on final
  failure; `id` on send = Workflow instance id (dedupe).
- One `JobWorkflow` class dispatches by function id; `scheduled()` runs the
  functions whose cron matches `controller.cron`.
- Swap `inngest` imports; delete `serve()` route and `inngest` dep.
- Proof: unit tests; locally save a tweet → it fills in via the Workflow.

## Phase 2 — Coach timer (supersedes ADR 0055's minute cron)

Done 2026-12-13 (ADR 0076): `CoachTimerObject` per user, `coach-wake` job,
`nextWake`, one hourly `coach-safety` job. Proven in `wrangler dev`: the
alarm fired at the reminder's second and sent it.

- `CoachTimer` Durable Object, one per user: `arm(at)` sets its alarm;
  `alarm()` runs the user's due work, then re-arms from `nextWake(userId)`.
- `nextWake`: earliest of scheduled `fire_at`, re-send/expire moments from
  `nextResend`, next check-in, next weekly review — skipping quiet hours.
- Re-arm after: `syncTaskReminders`, reminder delivered/acked, settings change,
  chat activity that affects check-ins.
- Delete the coach crons (fire, weekly review, reconcile, check-ins, run
  sweep, bundle sweep) — reconcile/sweeps become one daily safety cron.
- Proof: unit tests for `nextWake`; local DO alarm fires a reminder.

## Phase 3 — Site on Workers static assets

Done 2026-12-13: `scripts/build-site.sh` → `apps/server/.site`; Worker routes
/api, /ingest, else assets with SPA fallback. The OG middleware was dropped,
not ported: it called an endpoint that needs sign-in, so it never worked.

- Web SPA, terms/privacy/logo, OG-meta middleware, PostHog `/ingest` proxy,
  SPA fallback. Coach web build dropped.
- Proof: `wrangler dev` serves `/`, a deep link, `/terms`, OG tags for a share link.

## Phase 4 — Devbox proxy relay

Written 2026-12-13: `services/proxy-relay` (no dependencies; Node fetch with
`NODE_USE_ENV_PROXY`). Tested locally (auth, GET, POST). Needs a public
address (Tailscale Funnel) and the Decodo URL to go live.

- ~30-line relay beside the transcription service; shared secret; forwards
  through Decodo. `PROXY_RELAY_URL` + secret on the Worker.
- Proof: admin proxy-test route returns a YouTube page via the relay.

## Phase 5 — Cutover (needs the user: Cloudflare login, Workers Paid)

- `wrangler secret put` for every env var; Images binding.
- Deploy workflow: migrations → `wrangler deploy` (GitHub Action).
- Routes: `cliphy.app/*`, `api.cliphy.app/*` → Worker. Stripe webhook and
  Google OAuth URLs unchanged (same hosts).
- Smoke tests (`pnpm test:smoke`), save a tweet on the phone, check the
  stuck tweets get read by the extract sweep.

## Phase 6 — Remove Vercel + Inngest

Done in code 2026-12-13: Vercel build, entry and config, the Inngest runner,
client, route, sync workflow and package, `@sentry/node`, `undici`. Analytics
now keys on `NODE_ENV` and uses the Worker's `waitUntil`. Deploy:
`.github/workflows/deploy.yml` (on push; CI is disabled).

- Delete `vercel.json`, `scripts/build-vercel.sh`, `src/vercel.ts`,
  `@hono/node-server` (keep for local `pnpm dev` if useful).
- Update `docs/architecture.md`, providers notes, CLAUDE.md commands.
- User: delete the Vercel project and Inngest app.

## Open

- Transcription on Workers AI (Whisper) vs devbox Parakeet: measure later.
