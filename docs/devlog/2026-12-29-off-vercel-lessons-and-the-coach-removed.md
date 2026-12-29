---
day: 78
date: 2026-12-29
phase: Growth
title: "Day 78 — Off Vercel for good, tweets that teach get a lesson, and the coach removed"
---

**Production was down on Vercel (402); DNS moved to the Worker. Then a run of phone and tweet fixes, a Lesson + Try it prompt for tweets, and the coach taken out of Cliphy entirely.**

## What got done

- **Off Vercel:** Vercel answered every request with 402 DEPLOYMENT_DISABLED; saves between 2026-12-28 05:44 and 12-29 18:26 UTC were lost. Deleted the Vercel DNS records and attached cliphy.app, www and api to the Worker as custom domains; workers.dev off (1685887). Supabase's new secret key in place of service_role (8cbdbbc); a workflow copies GitHub secrets onto the Worker (4fd5963).
- **Tweets:** X Articles read whole, title, body and cover (4d7ff40); a quoted X Article and the text in a post's photos are read too (e090645). The 10 article tweets saved earlier were re-processed.
- **YouTube:** the bot check (`LOGIN_REQUIRED`) is retried instead of calling the video caption-less (a8e8c5e). Channel pictures are saved and shown on Library cards; 93 videos backfilled (4a7abad, 53fba74).
- **Phone:** no clipboard read on opening; a copied link is offered with Apple's Paste button (813a75a). The clip page got a compact header, Summary and Original tabs (5342669, fd26540, 06ed128), then a fixed top bar with back, share and a menu (open, archive, delete) and underline tabs that pin under it, chosen from canvas mockups (71af9f4).
- **Lesson + Try it:** a new tweet that teaches something gets a short lesson and a prompt to paste into an AI to apply it, shown on the clip page with a copy button (10c901e, 198d96c). Saved tweets: run the "Tweet lessons" workflow by hand (dry run on 10: 8 lessons, 2 teach nothing).
- **Coach removed** (9711ef8, ADR 0077): server routes, jobs, timer Durable Object, MCP and pairing; `apps/mac-helper`, `apps/mac-app`, `apps/runner`; the phone's Chat and Projects tabs, coach screens and Mac-window mode with its web-only code; shared types; 17 tables and `users.coach_enabled` (migration 056); the 123 clips the coach made from texts and their 122 pictures; the Mac helper's key. About 40,000 lines. The code is at the tag `coach-final`.

## Decisions

- The coach leaves Cliphy (ADR 0077): it was client operations, which belongs in Funnel Builder or an app of its own. Its data was saved to `~/Documents/cliphy-coach-archive` (every table, the clips and their pictures) before anything was dropped.
- `project:` tags stay. They were the owner's own convention before the coach (also on 66 browser tabs and in tag notes); only clips the coach made were deleted.
- An API key with a scope the server doesn't know is now refused, so dropping the runner scope can't turn a runner key into a full one.
- Lessons use `claude-sonnet-5-5`, in their own best-effort step after enrichment, so a failed lesson never fails a save.

## Issues

- The coach's message-processing kept costing a Claude call per burst of texts long after its task side was last used (2026-11-18).
- A shared fake-database test helper lived in `routes/coach/__tests__/helpers.ts`; ten non-coach tests used it. Moved to `apps/server/src/test/fakeSupabase.ts`.
- The local Anthropic key in old env files is dead (401); the live key is only in GitHub and on the Worker, so the lesson script was tested through the workflow.
- `expo export` fails at the Hermes step on the arm64 devbox (prebuilt x86 `hermesc`); `--no-bytecode` proves the bundle builds.

## What to remember

- Removing a Durable Object class needs a wrangler migration with `deleted_classes`; the old `new_sqlite_classes` entry stays as history.
- The share extension's native code changes only with an App Store build. Until then `modules/cliphy-share-store/index.ts` keeps a bridge for the installed build (extra `configure` argument, `setCoachOn`); drop it after the next build (BACKLOG).
- The owner should quit Cliphy Helper on the Mac and remove it from login items; its key is deleted, so it can no longer send anything.

---

## Commits

- 8cbdbbc use Supabase's secret key (SUPABASE_SECRET_KEY) in place of the service_role key
- 4fd5963 add a workflow that copies GitHub secrets onto the Worker
- 1685887 serve cliphy.app, www and api from the Worker; turn off workers.dev
- 4d7ff40 read X Articles: save the article's title, body and cover, not just its link
- a8e8c5e retry YouTube's bot check instead of calling the video caption-less
- 813a75a phone: stop reading the clipboard on opening; offer a copied link with Apple's Paste button
- e090645 tweets: read a quoted X Article whole, and the words in a post's photos
- 5342669 phone: a small thumbnail beside the title on a clip's page; only saved pictures stay large
- fd26540 send a clip's transcript with the single-clip response
- 06ed128 phone: clip page header like the extension's; Summary and Original tabs
- 4a7abad save a video's channel picture
- 53fba74 phone: video cards lead with the channel's picture and name, like tweet cards
- 71af9f4 phone: clip page bar with back, share and a menu; underline tabs stay under it
- 10c901e tweets that teach something get a lesson and a prompt to apply it
- 198d96c keep tweet lessons short
- 9711ef8 remove the coach

## Tomorrow's plan

- Mock up Library layouts that surface what matters now.
- Chat with a clip on the phone (the server's clip chat already exists).
