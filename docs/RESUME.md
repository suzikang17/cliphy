# Resume pointer

**State (2026-12-31):** The phone opens on Home with a search bar (ADR 0081). Your week replaces the weekly digest, and Reddit threads save with their comments through Apify (ADR 0082). Maps, Topics and Ask are live on the server, the phone and the Mac window. Followed creators are checked for new posts every morning (ADR 0083). The web app has none of these.

**Next:**

1. Owner: open Your week and press Make it now; save one Reddit thread from the Reddit app. Neither has run on the live server yet.
2. Owner: press Follow on a creator; the first check has not run on the live server yet. Map one Reddit user (ADR 0084): that has not run live either.
3. Archived clips come back in the clip list after a refresh: an Archived filter, or leave them out?
4. Decide whether to bring Maps, Ask and Topics to the web app (pages only; the API exists).
5. Owner leftovers: delete the Vercel project and Inngest app; run the Tweet lessons workflow with apply; decide on the unused Developer ID CSR/key in 1Password.

**Gotchas:** `apps/server/.dev.vars` ANTHROPIC key is stale (401): prove Claude calls on the live Worker. Python urllib gets 403 from Cloudflare; use curl. Apify clean output gives booleans as "True"/"False" strings. macOS GitHub runners sometimes are not acquired: rerun. A migration pushed to main applies on deploy. Shared checkout: stage by path; `supabase/` at root is not ours.
