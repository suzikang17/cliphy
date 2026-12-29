---
type: decision
created: "2026-12-29"
title: Remove the coach from Cliphy
date: "2026-12-29"
category: Product
revisit: "false"
---

# Remove the coach from Cliphy

## Why this choice

The coach (ADRs 0054–0068, 0076) turned client texts, read from Messages by a Mac helper, into requests, tasks, reminders and a chat on the phone. It was meant to grow into an assistant for website client work. By 2026-12-29 its reading side still ran a Claude call for every burst of texts (417 messages, 89 requests), but its task side had stopped: 8 tasks ever, the last on 2026-11-18. It also filed every picture in those texts as a clip (123 clips), which mixed client screenshots into the Library.

Client operations is not what Cliphy is for. Cliphy saves things and helps learn from them. The owner's other product, Funnel Builder, already keeps clients' contacts, tasks, boards and calendar, so client requests belong there or in an app of their own that talks to both. The owner asked for the coach to be removed completely, with no dead code left behind.

Removed: the server's coach routes, jobs, timer Durable Object (`deleted_classes` migration v2), MCP server and pairing; the runner key scope (an unknown scope is now refused); `apps/mac-helper`, `apps/mac-app`, `apps/runner` and the Mac app workflow; the phone's Chat and Projects tabs, coach screens, desktop (Mac window) mode and its web-only code and dependencies; shared coach types; the 17 coach tables and `users.coach_enabled` (migration 056); the 123 clips the coach made from texts, and their pictures. `project:` tags on the owner's own clips stay: they predate the coach. The share extension's native coach flag is removed in the native code; a two-line bridge in `modules/cliphy-share-store` keeps the installed App Store build working until the next one (BACKLOG).

A full copy of the coach's data (every table, the 123 clips and their pictures) was saved outside the repo before anything was dropped, for whatever takes this work up next.

## Options considered

- **Switch it off and keep the code** (`coach_enabled` false): stops the cost at once, but leaves about 15,000 lines, three apps and 17 tables to maintain through every change, as this month's move to Cloudflare showed.
- **Move it into Funnel Builder now:** the right home for client requests, but a different stack and rules (TanStack Start, its own tenancy and tests). It is a fresh design there, not a copy.
- **Remove it from Cliphy and keep the data outside the repo** (chosen).

## Tradeoffs

- Gains: one product with one purpose; no Claude calls on texts; no Mac helper, runner or timers to run; a smaller server, phone app and schema.
- Gives up: the request reading, task chains and runner as working code. The code is at the git tag `coach-final`; the ADRs and specs stay as the record if any of it is rebuilt elsewhere.
- The data is gone from the database; restoring it would mean re-creating the tables from migrations 038–055 and loading the saved copy.

## Amended 2026-12-29: the Mac app comes back

The Mac app was removed with the coach without asking, but it was also a quick saver like the extension. It is back (commit b999583) without any coach part: a menu-bar app that saves the copied link (⌥⌘S), takes dropped links and images, and shows the Library in a window (the phone app's web build with `EXPO_PUBLIC_TARGET=mac`). It connects with a code typed on the phone (Settings → Connect a Mac; `/api/pair`, table `mac_pairings`, migration 057). Still gone: `apps/mac-helper`, Messages reading, Claude Code connect, Chat and Projects.
