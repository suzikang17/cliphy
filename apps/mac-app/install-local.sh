#!/bin/bash
# Builds Cliphy Helper on this Mac and puts it in /Applications, replacing
# the copy there. Run it again after `git pull` to update. A locally built
# app is not quarantined, so it opens without a Developer ID (ADR 0079).
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname)" = "Darwin" ] || { echo "Run this on a Mac."; exit 1; }
pnpm install --frozen-lockfile
node build.mjs
rm -rf release/mac*
pnpm exec electron-builder --mac dir --publish never -c.mac.identity=null -c.mac.notarize=false
APP="$(ls -d release/mac*/Cliphy\ Helper.app | head -1)"
# An app with no signature at all does not start on Apple silicon.
codesign --force --deep --sign - "$APP"
osascript -e 'quit app "Cliphy Helper"' 2>/dev/null || true
sleep 1
rm -rf "/Applications/Cliphy Helper.app"
ditto "$APP" "/Applications/Cliphy Helper.app"
open "/Applications/Cliphy Helper.app"
echo "Installed $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "/Applications/Cliphy Helper.app/Contents/Info.plist")."
