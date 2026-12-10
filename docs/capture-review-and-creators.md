# Capture, review, creator research, and tab recovery

## What changed

- iPhone shares containing an X permalink go straight to the Library, even when X includes a title. Successful saves use a short nonblocking notice after the local outbox write. They no longer require dismissing an alert.
- `com.cliphy.app://quick-save?url=<percent-encoded URL>` saves a supplied link to the same durable outbox. An Apple Shortcut can get the clipboard, URL-encode it, prepend that route, and Open URLs. It does not read X's screen or obtain a link without a copy/share action. The shortcut still needs to be created on the phone; no iCloud installation link has been published.
- In the iOS share sheet, add Cliphy to Favorites using More → Edit where available. X can still display its own share menu first. A third-party app cannot add a private one-tap button inside X. One-tap X bookmark syncing is a separate, not-yet-implemented integration requiring the user's X OAuth connection and API access.
- Tweet thumbnails use the first usable photo/video still, then other candidates and the saved hero image. Photos with only `url` work; raw video files are never used as images. Failed candidates fall through on mobile/shared cards and web library cards. Old records with no usable media still require re-fetching from the source; no production records were rewritten.
- All enriched clip types use `chooseTags` (Jev for existing vocabulary; new topics remain suggestions). Existing tags survive. Without a Jev key, exact existing-tag matches remain available. Previously saved clips can use the existing bulk auto-tag controls.
- `/review` offers three picks from the latest 1,000 completed clips: explicitly planned next steps, ideas, actionable clips, then older reading. Decisions and next steps persist per user. “Next week” snoozes for seven days; “Done / decided” removes the item from review, not the library.
- `/creators` creates background research for an X handle or YouTube channel, displays progress, a source-linked brief, source popularity, and question/answer history for the current page session. Dossiers and imported sources persist per user.

## Creator coverage and requirements

The importer follows provider pagination, with a visible work ceiling of 100 X pages or 50 YouTube pages (at most 2,500 upload records). It deduplicates stored sources. X uses its user-timeline API, which can impose history and access limits; no claim is made to retrieve every lifetime tweet. Deleted/private posts are unavailable. YouTube traverses the uploads playlist rather than the short RSS feed, and attempts to read captions for each upload in bounded batches of five. Missing/blocked captions fall back to descriptions. The report gives the number of captioned, description-only, and shortened sources. Community posts are not included. Analysis uses at most 5,000 characters per X post/description and 60,000 characters per available video transcript. Reports clearly state these limits. Deals are historical mentions, not verified live offers. Rankings apply only to imported material (X likes + reposts; YouTube views).

Required backend configuration:

- Existing Supabase, Anthropic, and Inngest setup.
- `TYPESAFE_API_KEY` for Jev (`api.typesafe.ai`).
- `X_BEARER_TOKEN` with permission to read user timelines (`api.x.com`).
- `YOUTUBE_API_KEY` with YouTube Data API access (`www.googleapis.com`); caption access also requires `www.youtube.com` and its returned caption hosts through the existing transcript/proxy configuration.

The cloud configuration draft declares these requirements and destinations; it contains no supplied credential values. Saving the draft does not activate services or deploy the app.

Apply migrations `053_creator_dossiers.sql` and `054_clip_review.sql` through the normal migration workflow, deploy the backend and web app, and register the updated Inngest function list. Migrations were tested in embedded Postgres with owner-isolation checks; they were not applied to a live database. Live provider ingestion and model output could not be tested without credentials.

## Tabs

The Tabs view links to **Tab archive & automatic cleanup** (`archive.html`). Enable cleanup and choose 1, 3, 7, 14, or 30 idle days. It runs hourly and at worker startup; “Archive idle tabs now” runs it immediately. It is off by default.

- Native pinned tabs, active tabs, audible tabs, non-web pages, private tabs, and unknown last-visit times are excluded.
- Jev classification uses the existing organizer endpoint; cached classifications/site groups work offline.
- Page reading needs the browser's optional scripting/site permissions. The archive page offers a permission action. Password pages are skipped. Extracted excerpts can be sent to Cliphy for inferred context summaries. Inference is explicitly distinguished from known intent.
- Each recovery record is written to local extension storage before its tabs close. Storage failure aborts cleanup. URL, activity, and the enable switch are checked again immediately before closing.
- Records include URLs, titles, known opening times, last visits, snippets when available, and group context. Unknown historical opening times remain unknown. A background archive dashboard tab opens after cleanup.
- Restore reopens the recorded pages and keeps the archive. Archive records do not expire automatically. Storage is local to this browser profile; uninstalling/clearing extension storage removes it. The existing Trail feature handles manually closed tabs separately.
- Duplicate interception waits for the final loaded URL, preserves fragments and meaningful query parameters, rechecks both URLs before closing, and uses the existing cross-window activation fallback.

Rebuild and reload the unpacked extension from `apps/extension/.output/chrome-mv3`. The manifest adds the `alarms` permission. The cloud Chromium policy blocks unpacked extensions, so installation and real extension UI testing must happen in a browser that permits the extension. Do not alter managed-browser policy to work around this.

## Validation

- Web, server, and extension production builds passed.
- Shared, web, mobile, server, and extension type checks passed.
- Full suite: 2,072 passed and three known pre-existing failures (Voyage model expectation and two removed admin set-count route expectations). The pre-existing drag-event exception was fixed.
- Additional focused tests cover archive write failures, reactivation/navigation races, protected tabs, restore retention, URL versions, media fallbacks, review priority/snooze, provider pagination, route ownership, and SQL row isolation.
- Headless Chromium exercised web review plan/done actions, creator selection/questions, and a 390px layout with fixture auth/API responses. The archive screen was also exercised with mocked browser storage and permission APIs. These tests did not contact production services or establish real extension installation. Native iOS saving still needs a device check; its TypeScript and share/outbox tests passed.
