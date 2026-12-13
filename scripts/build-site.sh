#!/bin/bash
# Builds the files the Cloudflare Worker serves as static assets (ADR 0074):
# the web app plus the server's terms, privacy and logo pages.
# Output: apps/server/.site (wrangler.jsonc "assets.directory").
set -e
cd "$(dirname "$0")/.."

pnpm --filter web build

SITE=apps/server/.site
rm -rf "$SITE"
mkdir -p "$SITE/terms" "$SITE/privacy"
cp -r apps/web/dist/. "$SITE/"
cp apps/server/src/pages/terms.html "$SITE/terms/index.html"
cp apps/server/src/pages/privacy.html "$SITE/privacy/index.html"
cp apps/server/src/pages/logo.svg "$SITE/logo.svg"
echo "Site built in $SITE"
