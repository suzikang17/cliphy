---
type: decision
title: "iOS share sheet saves by itself, with a share-only key"
date: 2026-12-13
category: Capture
revisit: true
---

## Why this choice

Sharing to Cliphy still took a moment and left the owner inside Cliphy. ADR 0069 made the save itself instant, but `expo-share-intent`'s extension only hands the share to the main app and opens it: every share paid a cold start of the whole app (fonts, session, the Library loading) before "Saved" appeared, and then needed "◀ Back". The owner wants to share and be straight back where they were, as Pocket, Raindrop and Instapaper do.

The extension now saves on its own: a link is posted (`POST /api/clips`), images are shrunk to 2000 px and uploaded in a background `URLSession`, a "Saved to Cliphy" card shows and the sheet closes (~0.6 s plus the request). It falls back to opening the app when there is no key yet, or when the coach is on and the share might be for Chat (images, or text that is more than a link), so ADR 0069's Chat-or-Library choice is unchanged. A link that can't be sent is queued in the App Group and goes out through the app's outbox.

## Options considered

- **Keep opening the app, start it faster.** Still a full app launch per share and a trip back; the fastest cold start is still seconds.
- **`expo-share-extension` (React Native inside the extension).** Renders RN in the extension; heavy against the extension's ~120 MB memory limit, slower to appear, a second JS bundle.
- **Queue only, send on next app open.** Instant, but the link isn't in the library (Mac, extension) until the phone app is opened.
- **Patch `expo-share-intent`'s controller + a share-only key (chosen).** Small native change via `pnpm patch` (no fork, no new Xcode target plumbing); the existing App Group carries the key.

## Tradeoffs

- **Gain:** sharing never leaves the app you're in; links reach the library at once.
- **Key on the phone:** a `cliphy_sk_` key with scope `share` (migration 055) sits in the App Group's UserDefaults. It can only `POST /clips` and `/clips/image` (`SHARE_CALLS`), so a lifted key can add clips but read nothing. One per account per install name; revoked on sign-out. A 401/403 makes the extension forget it and fall back to the app until it makes a new one.
- **Images are fire-and-forget:** a background upload that fails isn't retried or reported. Links are confirmed (2xx or 409) or queued.
- **A patch to maintain:** `expo-share-intent` is pinned to 6.0.0; upgrading means redoing `patches/expo-share-intent@6.0.0.patch`.
- **Only testable on a device** (TestFlight); the Swift was written without a compiler here (Linux) and is checked by the EAS build.
- **Revisit** if images need confirmation, or if more than one phone per account needs its own key (a new key of the same name replaces the old).
