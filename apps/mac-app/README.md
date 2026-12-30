# Cliphy Helper (Mac app)

A small menu-bar app, like the browser extension: save things from the Mac,
and look at them quickly in a window.

- **Save copied link** (menu, or ⌥⌘S anywhere): saves the link on the clipboard.
- **Drop** a link, text with a link in it, or image files on the menu-bar icon
  or the window. A dropped page asks whether to save the link or its images.
- **Open Cliphy**: a window with the app itself.

The menu shows how the last save went ("Saved", or the server's message), the
account the Mac is connected to, Disconnect and Quit.

## Connecting

The first time, the window shows a code. On the phone: Settings → Connect a
Mac, then type the code. The Mac asks the server every 3 seconds until the
phone has entered it, then receives its own API key (`POST /api/pair/start`,
`POST /api/pair/poll`; see `src/pair.ts` and `apps/server/src/routes/pair.ts`).
The key is kept in `~/.cliphy-helper/config.json` (readable only by you) and
checked at each launch with `GET /api/auth/me`; a refused key (401) means
pairing again.

## The app in the window

The window shows the phone app (`apps/mobile`) built for the web into `web/`
by `build.mjs` with `EXPO_PUBLIC_TARGET=mac`. The Mac app serves it at
`app://cliphy/` and answers its `/api/` calls itself, adding the Mac's own key
(`src/appServer.ts`), so the page never sees the key and needs no sign-in. See
`docs/decisions/0064`. Until `web/` is built the window says so.

```sh
pnpm --filter cliphy-helper-app preview   # the app in a browser, on made-up data (any machine)
node build.mjs --no-web                   # rebuild the Mac's own code only
```

## Building

```sh
pnpm --filter cliphy-helper-app build   # bundle into dist/ and export the web app into web/
pnpm --filter cliphy-helper-app start   # run from source (on a Mac); fetches Electron the first time
pnpm --filter cliphy-helper-app dist    # disk image in release/ (on a Mac)
```

The "Mac app" workflow builds it on every change and uploads two artifacts:
the disk image, and pictures of each screen drawn with made-up data
(`CLIPHY_SMOKE_OUT=<dir>` makes the app do that and exit).

It starts at login once connected, lives in the menu bar, and keeps running
when the window is closed; Quit is in the menu. Quit the installed Cliphy
Helper before running `start`; only one copy runs at a time.

## Installing on your own Mac

Builds are not signed with a Developer ID (ADR 0079 has what switching that
on takes), so the simplest install is to build it on the Mac itself: a
locally built app is not quarantined and opens without a warning.

```sh
git pull
pnpm --filter cliphy-helper-app install-local
```

That builds for this Mac, quits the running copy, replaces
`/Applications/Cliphy Helper.app` and opens it. Run the same two lines to
update. The pairing key lives in `~/.cliphy-helper`, so it survives updates.
Full Disk Access may need granting again after a rebuild, since the app's
signature changes.

A disk image downloaded from the workflow's artifacts is quarantined: allow it
in System Settings → Privacy & Security → "Open Anyway", or run
`xattr -dr com.apple.quarantine "/Applications/Cliphy Helper.app"`.

## Settings for development

- `CLIPHY_API_URL`: the server (default `https://api.cliphy.app`).
- `CLIPHY_HELPER_DIR`: where the key and the log are kept (default `~/.cliphy-helper`).
