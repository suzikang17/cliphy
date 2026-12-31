---
day: 78
date: 2026-12-29
phase: Growth
title: "Day 78 — Off Vercel for good, tweets that teach get a lesson, the coach removed, and account maps"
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

## Evening: account maps and Library topics

### What got done

- **Account maps** (ADR 0078): paste an X account or a YouTube channel; Apify fetches its posts or videos, Haiku 5.5 writes a short note per video from its transcript, Sonnet 5.5 groups everything into a thesis and ideas (main points, what to start with, a Try it prompt). Pro only, 5 a day, with a cost estimate before starting. Commit 3e3df0f (migration 058, `/api/maps`, job `build-map`, APIFY_TOKEN copied by `worker-secrets.yml`).
- **Library topics**: your own clips grouped into topics with what they say, where they agree and differ; "Make a plan from these" writes a plan and saves it as a note. `/api/topics`, job `library-topics`.
- Transcripts YouTube refuses for now get one more Apify run; video notes start with the claim (66472fb).
- Phone: Library tabs Clips · Topics · Maps, map / idea / start-a-map / topic screens in the lighter style; saved posts titled by their text (8db5b51).
- Live proof: Chris Koerner, 27 videos (3 re-uploads merged), $0.05 at Apify; Paul Graham, 300 posts, $0.12; both ready in about 3 minutes. Topics: 12 from 185 clips. A plan in 11 s.

### Issues

- 10 of 27 transcripts came back `VideoUnplayable` (not permanent): YouTube's bot check on the scraper. Fix: retry the misses once.
- The scraper's clean output gives `success` / `is_permanent_error` as the strings "True"/"False": a truthiness check reads "False" as true.

### What to remember

- The `ANTHROPIC_API_KEY` in `apps/server/.dev.vars` is stale: Claude calls were proven on the live Worker instead.
- Cloudflare in front of cliphy.app answers Python's default user agent with 403; curl gets through.
- The old Creators feature (`creator_dossiers`, `/creators` web page, official X/YouTube APIs never keyed) is superseded by maps and can be removed.
- Apify also has AEO scrapers: Google AI Mode ($0.20 a query), AI Overviews ($0.003), and multi-engine answer scrapers (about $0.01–0.03).

### Later: ask a map's account; creator research removed

- `POST /api/maps/:id/chat`: Sonnet 5.5 answers from the account's own posts or video notes (the whole map in a cached system block), cites them as [n]; the server renumbers marks to the answer's sources and keeps the chat on the map (migration 059). 50 questions a day per map. Live: two questions on the Paul Graham map, 8–10 s each, every claim cited (9c58395).
- Phone: "Ask <name>" under the thesis, a chat with tappable source pills and a sources list (32ca598).
- The creator research feature (official X / YouTube APIs, keys never set, 0 rows) is gone: routes, job, web page, shared types, tables. Its page-summary helper lives on as `services/evidence.ts` for the tab context route.

### Later still (2026-12-30): web vs Mac, and how the Mac app updates

- Checked parity: the Mac window is the phone app built for the desktop and passes every `/api/` call (POST too), so it has Topics, Maps, Ask and lessons; the web app (`apps/web`) has none of them.
- Self-update built but left off (ADR 0079): `src/updates.ts` (electron-updater, check at launch and every 4 h, "Restart to update" in the menu), and the workflow versions builds `0.3.<run>`, signs and notarizes them and publishes to R2 only when the `MAC_CERT_*` / `MAC_NOTARY_*` secrets exist (240c0d3). The owner chose to build on their own Mac instead: `pnpm --filter cliphy-helper-app install-local` (1d54b0e). A locally built app is not quarantined, so no Developer ID is needed. Not yet run on a Mac.
- Three Mac builds failed with "job was not acquired by Runner": GitHub had no macOS runners free. Rerunning fixed it; not our code.
- The first publish job tried `wrangler r2 bucket create` with an unsigned build and failed; the step now skips when unsigned (1d54b0e, verified on run 52647756681).
- An unused Developer ID CSR and private key are in 1Password ("cliphy mac developer id CSR" / "… private key").

### Phone not updating; Arabic transcripts (2026-12-30)

- **Maps missing on the phone:** the coach removal (9711ef8) changed the share-store Swift module, so the app's fingerprint runtime moved from 487e534b to 5f14b9d7 and no EAS Update since b999583 reached the Dec 13 App Store/TestFlight build. Started a production build with TestFlight submit (eas-build.yml run 52680395847, succeeded). Remember: any change under `apps/mobile/modules/**/ios` needs a native build, not just an update.
- **Arabic transcripts on English videos:** `pickTrack` took YouTube's first caption track, which on videos with many translations can be Arabic. Picking the `asr` track fixed 1 of 5 (60f6b35); on AI-dubbed videos even the asr track was Arabic. Now the reader's language (summary_language) wins, written over auto, then asr, then the first (3243cc0). All 5 clips re-run and now English.

### Inbox tab (2026-12-30)

- Bottom bar is now Inbox · + · Library; the app opens on Inbox. Inbox = **To read** (saved, not opened: `clips.read_at` is null; migration 060 marked everything older than 14 days read, leaving 11) plus **Suggested** (latest weekly digest picks and podcast episodes awaiting approval, with Save/Skip through the existing digest and podcast routes). `GET /api/inbox`, `POST /api/summaries/:id/read|unread` (cbce2b1). Phone: Inbox screen, Done / Mark all done, opening a clip marks it read, Mark unread on the clip page, unread dots in Library (9b398d9, aa2e22f). EAS Update on runtime 5f14b9d7, the Dec 30 TestFlight build.
- The owner's sources are all off (Liked/Watch Later pulls inactive, no podcasts, digest never run), so Suggested shows links to turn one on.
- GitHub Actions left the cbce2b1 runs queued for ~50 minutes with no runner and status "operational"; they started on their own.

### Map from a clip (2026-12-30)

- Start-a-map sheet: the iPhone URL keyboard had no @ key; now the default keyboard, the sheet declared in the root stack instead of from inside the screen, keyboard insets from the scroll view (917337e).
- X clips: "Map @handle" under the post and in the menu, opening the sheet filled in (7191c3d).
- YouTube clips: "Map <channel>"; the server turns a video link into its channel through YouTube's oEmbed `author_url` (no key, no bot check) (ab79df2, bf9ba23). Live preview of a saved video gave @TheJapaneseMethod0, ~$0.49 per 100 videos.

### Maps read whole X threads (2026-12-31)

- X maps were missing most of a thread's content: the search leaves out replies (`-filter:replies`), and the posts after a thread's opener are the author's replies to themselves. The grouping prompt also cut every post at 700 characters.
- After the scrape, each post with replies is read through FxTwitter's free thread endpoint (`services/map-threads.ts`) and the whole thread is stored on its opener. FxTwitter returns only about 30 to 40 posts of a longer thread, so the reader carries on from the last one: a 41-post thread came back as 31 posts in one call, whole after following it. 60 calls, six at a time, took 10 s with no refusals.
- Prompts now take up to 6,000 characters an item (20,000 when asking the account), with the longest shortened first past 600,000 in all. When FxTwitter can't be read, the opener is kept alone, with a warning in the log only.
- Not yet run through a real map build (no Apify key on the devbox). Maps made before this need to be made again.
- A map's ••• menu has "Map again": the start-a-map sheet with the account filled in. It makes a new map and keeps the old one.

### Map screens: round buttons, Ask pinned, dropped styles (2026-12-31)

- **On the phone NativeWind drops a Pressable's style when it is a function** (`style={({ pressed }) => …}`): seen on the iPhone as idea cards with no border or padding and "Ask" with its icon above its words. The web build draws them correctly, so the preview doesn't show it. `Tap` in `mapsUi.tsx` takes a plain style and dims while pressed; Maps, Topics and Inbox use it. `subscriptions.tsx` still has seven of the old form.
- Main and quiet buttons are round and as wide as their label; "+ New map" sits at the top right of the list beside the count. Ask is the chat's message box pinned to the bottom of a map and each of its ideas, and opens the chat with the keyboard up.
- The Mac app's `preview` has made-up maps, so these screens can be looked at in a browser.
- **Bold never showed on the iPhone.** The app loads DM Sans as three separately named fonts, and iOS ignores `fontWeight` (and NativeWind's `font-bold`) on "DMSans"; a browser fakes the bold, which hid it. Maps, Topics, Inbox and the Library header now name the cut (`BOLD`, `MEDIUM` in `mapsUi.tsx`) and keep to six sizes, checked by `mapFonts.test.ts`. The other screens still ask for bold the old way.
