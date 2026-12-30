---
type: decision
title: "Mac app updates itself: Developer ID, notarization, electron-updater from R2"
date: 2026-12-30
category: Capture
revisit: true
---

## Status (2026-12-30)

Built, not switched on. For now the owner builds the app on their own Mac from the repo (a locally built app is not quarantined, so Gatekeeper lets it run unsigned) and updates by pulling and rebuilding. The updater code ships and stays idle: unsigned builds are not published. To switch on: make a Developer ID Application certificate (Xcode → Settings → Accounts → Manage Certificates), export it as .p12, add an App Store Connect API key for notarizing, set the `MAC_CERT_*` and `MAC_NOTARY_*` secrets, and add the `/downloads/mac/` Worker route over the R2 bucket.

## Why this choice

The Mac app (ADR 0061, 0077) was unsigned: every change, even to the screens it shows, meant downloading a new disk image, right-clicking past Gatekeeper and granting access again. Self-update on macOS needs a Developer ID signature, and the Apple Developer account already exists for the phone app.

- Each build of `apps/mac-app` on main is signed with the **Developer ID Application** certificate and **notarized** with an App Store Connect API key, in `.github/workflows/mac-app.yml`. Versions are `0.3.<run number>`.
- The signed zip, its blockmap and `latest-mac.yml` go to the R2 bucket `cliphy-downloads` under `mac/`; the Worker serves them at `cliphy.app/downloads/mac/` (also a stable `Cliphy-Helper.dmg` link).
- The app (`src/updates.ts`, electron-updater, generic provider) checks at launch and every 4 hours, downloads in the background, installs on quit, and offers "Restart to update" in the menu.
- The certificate request was made with openssl (no Mac Keychain); the private key is in 1Password.

## Options considered

- **Load the window's screens from cliphy.app** (like the phone's over-the-air updates): no signing, but changes to the app itself still need a reinstall, and Gatekeeper still blocks the first launch. Kept as a later addition if screen updates should land faster than a Mac build.
- **GitHub Releases as the feed:** the repo is private, so the app would carry a token.
- **Supabase Storage:** 50 MB file limit on the current plan; the universal zip is around 200 MB.

## Tradeoffs

- A Mac build takes longer (notarization adds minutes) and publishes on every push that touches the phone app, since the window is the phone app.
- The universal build is large; arm64-only would halve each download.
- Unsigned builds (no secrets, e.g. a fork) are built and tested but not published: they could not replace a signed install.
