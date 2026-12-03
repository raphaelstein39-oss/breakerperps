#!/usr/bin/env bash
# Fails if the app build contains a keyed RPC URL ("api-key="). Prints file
# names only, never the matching text. Run after `bun run --cwd app build`.
set -u
DIST="${1:-app/dist}"
[ -d "$DIST" ] || { echo "check-dist: $DIST not found; build first"; exit 2; }
HITS=$(grep -rl --binary-files=text 'api-key=' "$DIST" || true)
if [ -n "$HITS" ]; then
  echo "check-dist: FAIL, \"api-key=\" found in:"; echo "$HITS" | sed 's/^/  /'; exit 1
fi
echo "check-dist: pass, no \"api-key=\" in $DIST"
