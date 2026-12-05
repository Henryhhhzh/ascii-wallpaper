#!/bin/bash
# Swaps one downloaded aerial wallpaper video for ours, so the lock screen plays it.
# On macOS 26 aerials live in your own Library, so no sudo is needed.
#   tools/install-lockscreen.sh <aerial id>   swap it in (the original is backed up first)
#   tools/install-lockscreen.sh --undo        put the originals back
set -euo pipefail

AERIALS="$HOME/Library/Application Support/com.apple.wallpaper/aerials/videos"
OURS="$HOME/Movies/currents-lockscreen.mov"
BACKUP_DIR="$HOME/Movies/aerial-backup"

if [ "${1:-}" = "--undo" ]; then
  for f in "$BACKUP_DIR"/*.mov; do cat "$f" > "$AERIALS/$(basename "$f")"; echo "restored $(basename "$f")"; done
else
  TARGET="$AERIALS/${1:-}.mov"
  if [ -z "${1:-}" ] || [ ! -e "$TARGET" ]; then
    echo "Give the id of a downloaded aerial. Downloaded:"
    ls "$AERIALS" | sed 's/\.mov$//'
    exit 1
  fi
  mkdir -p "$BACKUP_DIR"
  [ -e "$BACKUP_DIR/$1.mov" ] || cp "$TARGET" "$BACKUP_DIR/"
  # written over in place, so the file keeps the attributes macOS set on it
  cat "$OURS" > "$TARGET"
  echo "replaced $1 (original backed up in $BACKUP_DIR)"
fi
killall WallpaperAerialsExtension WallpaperAgent 2>/dev/null || true
