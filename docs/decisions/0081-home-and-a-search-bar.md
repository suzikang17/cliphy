---
type: decision
created: "2026-12-31"
title: The phone opens on Home, with a search bar in place of tabs
date: "2026-12-31"
category: Mobile
revisit: "true"
---

# The phone opens on Home, with a search bar in place of tabs

## Why this choice

The owner didn't use the Inbox, and the bottom bar (Inbox, plus, Library) didn't take her where she was going: to something she saved, or to a creator she had mapped.

- **Home** shows creators, the six newest clips and topics, each with a link to all of it. Inbox and Library are gone as places of their own.
- **One glass bar at the bottom** searches everything and takes a pasted link. It shrinks while you scroll down. The plus beside it saves something new. A creator's page has Ask there instead, with search beside it.
- **Search** finds clips on the server, and creators' ideas and topics on the phone, which already has all of them.
- **All clips** is the old Library list as rows by day, with filters the server applies (`?source=`, `?unread=1`), since the list is paged.
- **Every screen is on one stack**, with Back and the edge swipe. `/home` is its root; the blank `/` only decides between it and sign-in.
- **The words say creators**, not maps. Routes and code still say `maps`.

## Options considered

- **Keep the tabs and add Maps:** three places to look, and still no search from anywhere.
- **A menu button:** hides what she opens most.

## Tradeoffs

- Voice notes no longer play inside the list, and pictures are small there: a tap opens the clip.
- The Inbox screen stays, reached from Home when podcasts or the digest suggest something. Whether to keep suggestions is still open.
- Apple's glass (`expo-glass-effect`) needs iOS 26; older phones get a near-solid bar. It must never sit inside something less than fully opaque, or it doesn't draw.

## Not built yet

What is new from a creator since you last looked. A map is a snapshot; this needs regular checks for new posts.
