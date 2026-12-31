# Map items are clips: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A map's videos and posts are clips she can open on the clip page, kept out of the Library until she taps Save.

**Architecture:** `clips.saved_at` marks what she saved. Library reads go through one helper that filters on it; a map links its items to clips by `clip_id`. Two releases: code first, then the backfill of existing maps.

**Tech stack:** Hono, Supabase Postgres, Cloudflare Worker jobs, Expo, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-maps-as-clips-design.md`

## Global constraints

- An unsaved clip never appears in Library, Inbox, queue, search, related, Topics, tags, digest, usage or admin counts, and never uses the monthly count.
- A map never overwrites anything on an existing clip; it may fill an empty `transcript`.
- Map reads name their columns; never `select("*")` on `clips` for a list of map items.
- Errors show the system's own message, else "Error".
- Migrations run before the Worker deploys: the old Worker must keep working after each.
- Three unit tests fail on main already (`admin/users.test.ts` ×2, `embedding.test.ts` ×1). No others may.

## Review focus

- The same post pasted as `twitter.com/…?s=20` when a map holds it as `x.com/…`: one clip, now saved (Task 3).
- She is at her monthly limit and saves a map's video: allowed (Task 3).
- A map video's summary fails: no count is given back (Task 4).
- Two maps build at once over the same videos: one unsaved clip each (Task 5).
- She deletes a saved clip a map links, then opens it from the map: it opens, unsaved, without her notes (Task 6).

---

### Task 1: Migration 061 and its database test

**Files:** create `apps/server/supabase/migrations/061_maps_as_clips.sql`, `apps/server/scripts/test-migration-061.sql`.

**Produces:** `clips.saved_at`, `clips.external_id`, `account_map_items.clip_id uuid references clips on delete set null`; index `clips_unsaved_external_uniq (user_id, source_type, external_id) where saved_at is null and deleted_at is null`; index `(user_id, saved_at desc) where saved_at is not null`; functions, all service role only:

- `save_unsaved_clip(p_user_id uuid, p_source_type text, p_external_id text) returns setof clips`: sets `saved_at = now()` on the unsaved clip, returns it, or no row.
- `enqueue_video(…)`, same signature: first tries `save_unsaved_clip`; when it returns a row the outcome is `{"outcome":"promoted","row":…}`, before the duplicate and limit checks. Duplicate check and position count only `saved_at is not null`.
- `match_clips(…)`, same signature, plus `saved_at is not null`.
- `delete_account_map(p_user_id uuid, p_map_id uuid) returns boolean`: deletes the map, then its unsaved clips no other map links, in one transaction.

- [x] Write the SQL test (a transaction that rolls back, `raise exception` on a wrong result): backfilled `saved_at = created_at`; an insert without `saved_at` is saved; a second unsaved clip for the same video raises 23505; `enqueue_video` on an unsaved clip answers `promoted` with the count unchanged, also at the limit; `match_clips` leaves out an unsaved clip with an embedding; `delete_account_map` keeps saved clips and clips another map links.
- [x] Apply migrations 001–060 to a throwaway database in its own container, run the test, see it fail; write 061; see it pass.
- [x] Commit.

### Task 2: One way to read the Library

**Files:** create `apps/server/src/lib/library.ts`, `apps/server/src/lib/__tests__/library-guard.test.ts`; modify `lib/mappers.ts` and every Library-type read the spec names.

**Produces:** `libraryClips(columns?: string, options?: { count?: "exact"; head?: boolean })`: `supabase.from("clips").select(columns, options).not("saved_at", "is", null)`. `toClip` answers `createdAt: saved_at ?? created_at` `savedAt?: string`, and `unsaved: true` when `saved_at` is null.

- [x] Write the guard test: every non-test file under `src` containing `from("clips")` is in `ALLOWED: Record<string, string>` (path → reason). It fails, listing the files.
- [x] Move lists, counts, searches and tag reads to `libraryClips`; order by, page by and apply the free plan's seven days to `saved_at`. By-id reads and writes stay, on the allowlist.
- [x] Update the route tests' query mocks. Run `npx vitest run apps/server`. Commit.

### Task 3: Every way of saving promotes

**Files:** create `apps/server/src/services/save-clip.ts` and its test; modify `enqueue-video.ts`, `routes/clips.ts`, `routes/queue.ts` (batch), `routes/summaries.ts`, `quick-save.ts`, `subscriptions.ts`, `lib/validation.ts` or a new `lib/externalId.ts`.

**Produces:**

- `externalIdOf(sourceType: string, url: string): string | null`: YouTube video id; X status id from `x.com`, `twitter.com`, `mobile.`, with any query; else null. Written on each new YouTube and X clip.
- `promote(userId: string, sourceType: string, externalId: string): Promise<ClipRow | null>`: calls `save_unsaved_clip`, then `afterSave`.
- `afterSave(row: ClipRow): Promise<void>`: no `summary_json` → `readInFull(row)` (Task 4); has one → `clip/embed.requested`.
- `POST /summaries/:id/save` → `{ summary }`. Already saved: the same answer, no job.

- [x] Tests: each of share, queue, batch, quick save, digest keep and subscriptions on an unsaved clip inserts nothing, takes no count and answers as a normal save; `twitter.com/a/status/1?s=20` promotes a clip held as `x.com/a/status/1`; Save twice sends one job.
- [x] Implement, run, commit.

### Task 4: Reading a clip in full

**Files:** modify `functions/summarize-video.ts`, `functions/embed-clip.ts`, `functions/extract-clip.ts`, `routes/summaries.ts`; create `services/read-in-full.ts`; tests beside each.

**Produces:** `readInFull(row: ClipRow): Promise<"started" | "running" | "done">`, and `POST /summaries/:id/full` → `{ summary }`. A video goes to `pending` and sends `video/summarize.requested` with `counted: false`; a post sends `clip/extract.requested` with `keep: true`.

- [x] Tests for `summarize-video`: the lookup filters on `youtube_video_id` (assert the column name) and the same `transcript_language`; the clip's own transcript is used first; a reused transcript fills only empty title, channel and length; `counted: false` never calls `decrement_monthly_count`, and an event without it still does; an unsaved clip is summarized with no tags and no embedding event.
- [x] Tests for posts: with `keep: true` a failed read leaves the content and `completed`; an unsaved post gets a summary, no tags, no embedding.
- [x] Tests for `/full`: with a summary it starts nothing; two calls at once start one job (update guarded on `status = 'completed'` and no summary).
- [x] Implement, run, commit.

### Task 5: Building a map writes clips

**Files:** create `services/map-clips.ts` and its test; modify `functions/build-map.ts`, `services/map-sources.ts`, `services/transcript.ts` (only if `assembleTranscript` needs a shared type).

**Produces:**

- `linkClips(map: { id: string; user_id: string; platform: "x" | "youtube" }, rows: ItemRow[], channel: string | null): Promise<Map<string, string>>` (item id → clip id): saved first, then unsaved, else insert; on 23505 read the winner. Sets `clip_id`.
- `heldTranscripts(videoIds: string[]): Promise<Map<string, string>>`, English or unknown language.
- `keepTranscripts(clipIds: Map<string, string>, texts: Map<string, string>): Promise<void>`: only where `transcript is null`.
- `timedTranscript(t: ScrapedTranscript): string | null`: `assembleTranscript` over `timestamped` (`{ text, start, duration }`, seconds), else `non_timestamped`; cut at `MAX_TRANSCRIPT_LENGTH`.

- [x] Tests: `timedTranscript` gives `[0:00] Hello` for a line starting at 0.08; a saved clip is linked and none of its fields change; a held transcript is not sent to Apify; transcripts are saved before the first `videoNote` call; a folded thread part's unsaved clip is removed and a saved one is kept.
- [x] Implement: link after `save-videos` and after threads are folded. Run, commit.

### Task 6: Map routes and deleting

**Files:** modify `packages/shared/src/maps.ts` (`MapItem.clipId?: string`, `MapItem.saved?: boolean`), `routes/maps.ts`, `routes/summaries.ts`, `routes/queue.ts` (delete).

- [x] Tests: items carry `clipId` and `saved`; an item with no clip has neither; `DELETE /maps/:id` calls `delete_account_map`; deleting a saved clip a map links clears `saved_at`, `tags`, `suggested_tags`, `user_notes`, `archived_at` and `embedding`, and answers `{ deleted: true }`; one no map links is soft-deleted as today.
- [x] A test that seeds five unsaved clips and checks every Library-type route's query carries the `saved_at` filter.
- [x] Implement, run, commit.

### Task 7: Phone

**Files:** modify `app/maps/[id]/[idea].tsx`, `app/maps/[id]/chat.tsx`, `app/summary/[id].tsx`, `app/(tabs)/index.tsx`, `lib/api.ts`, `lib/maps.ts`; tests in `lib/__tests__/maps.test.ts`.

**Produces:** `itemTarget(item: MapItem): { clip: string } | { url: string }`; `libraryChange(payload): "remove" | "refetch" | "ignore"`; `saveClip(id)`, `readClip(id)`.

- [x] Tests: `itemTarget` prefers the clip; `libraryChange` ignores an insert or update whose `saved_at` is null unless the clip is on screen.
- [x] Items open `/summary/<clipId>?note=<map id>`, the note read from the map's item. An unsaved clip asks `/full` on opening when it has no summary, polls while it runs, shows Save, and hides archive, unread, delete and tags. The Library groups refetches within 1 second.
- [x] Typecheck and run the phone's tests. Commit.

### Task 8: Release

- [x] Full checks: server typecheck, mobile typecheck, lint, `pnpm test:unit`; the SQL test again. ADR 0080, `docs/providers.md` if costs changed, devlog.
- [x] Rebase on main, merge, push. Wait for Deploy to pass. Check a Library list's count is unchanged in production.
- [x] Migration `064_link_existing_maps.sql`: insert unsaved clips for items with no `clip_id` (skipping any she has), then link. Test it as in Task 1, push, and check again that the Library's count is unchanged and every item has a clip.
- [x] Open a video from an existing map on the phone: note, then summary and transcript; Save; it is first in the Library. Screenshots.
