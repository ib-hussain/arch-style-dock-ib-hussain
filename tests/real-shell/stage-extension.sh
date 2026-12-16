#!/usr/bin/env bash
# usage: stage-extension.sh <git revision, or . for the working tree> <destination directory>
# Copies what the Shell runs (the tracked root-level runtime files, the manifest, stylesheet, schema and logo) into a clean
# directory, so that a build can be tried and an older commit tried next to it: stage-extension.sh 3f8423d /tmp/dock-old
set -eu
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(git -C "$HERE" rev-parse --show-toplevel)
REV=$1; DEST=$2
rm -rf "$DEST"
mkdir -p "$DEST/media"
FILES="extension.js prefs.js lib metadata.json stylesheet.css schemas media/logo.png"
if [ "$REV" = "." ]; then
  for f in $FILES; do cp -r "$ROOT/$f" "$DEST/$f"; done
  node "$ROOT/tools/stage-fonts.mjs" "$ROOT/assets" "$DEST/assets"
else
  git -C "$ROOT" archive "$REV" $FILES | tar -x -C "$DEST"
  if git -C "$ROOT" cat-file -e "$REV:tools/stage-fonts.mjs" 2>/dev/null; then
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    git -C "$ROOT" archive "$REV" assets | tar -x -C "$tmp"
    node "$ROOT/tools/stage-fonts.mjs" "$tmp/assets" "$DEST/assets"
  fi
fi
rm -f "$DEST/schemas/gschemas.compiled"
echo "staged $REV in $DEST"
