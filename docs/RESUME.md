# Resume pointer

**State (2026-12-30):** Live: account maps (X / YouTube via Apify), Library Topics with plans, and "Ask <account>" chat on a map — server, phone, and the Mac window (which is the phone app). The web app has none of these. Mac app self-update is coded but off (ADR 0079); the owner installs by building on their own Mac. Creators feature removed.

**Next:**

1. Owner: install the new TestFlight build (Dec 30); Maps/Topics are under Library → Clips · Topics · Maps. Then on the MacBook, `git pull && pnpm --filter cliphy-helper-app install-local` (never run on a Mac yet; the script is `apps/mac-app/install-local.sh`).
2. Decide whether to bring Maps, Ask, Topics and tweet lessons to the web app (pages only; the API exists).
3. Owner leftovers: force-close the phone app twice for the OTA update; delete the Vercel project and Inngest app; run the Tweet lessons workflow with apply; decide on the unused Developer ID CSR/key in 1Password.

**Gotchas:** `apps/server/.dev.vars` ANTHROPIC key is stale (401): prove Claude calls on the live Worker. Python urllib gets 403 from Cloudflare; use curl. Apify clean output gives booleans as "True"/"False" strings. macOS GitHub runners sometimes are not acquired: rerun. A migration pushed to main applies on deploy. Shared checkout: stage by path; `supabase/` at root is not ours.
