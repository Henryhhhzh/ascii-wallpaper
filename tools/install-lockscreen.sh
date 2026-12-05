#!/bin/bash
# Swaps the most recently downloaded aerial wallpaper video for ours, so the lock screen plays it.
# Pick an aerial in System Settings > Wallpaper first (so macOS downloads it), then run with sudo.
# Undo: tools/install-lockscreen.sh --undo
set -euo pipefail

AERIALS="/Library/Application Support/com.apple.idleassetsd/Customer/4KSDR240FPS"
OURS="$HOME/Movies/currents-lockscreen.mov"
BACKUP_DIR="$HOME/Movies/aerial-backup"
[ -n "${SUDO_USER:-}" ] && OURS="/Users/$SUDO_USER/Movies/currents-lockscreen.mov" && BACKUP_DIR="/Users/$SUDO_USER/Movies/aerial-backup"

if [ "${1:-}" = "--undo" ]; then
  for f in "$BACKUP_DIR"/*.mov; do cp "$f" "$AERIALS/"; echo "restored $(basename "$f")"; done
else
  TARGET=$(ls -t "$AERIALS"/*.mov 2>/dev/null | head -1 || true)
  [ -z "$TARGET" ] && { echo "No aerial downloaded yet: pick one in System Settings > Wallpaper and let it download."; exit 1; }
  mkdir -p "$BACKUP_DIR"
  [ -e "$BACKUP_DIR/$(basename "$TARGET")" ] || cp "$TARGET" "$BACKUP_DIR/"
  cp "$OURS" "$TARGET"
  echo "replaced $(basename "$TARGET") (original backed up in $BACKUP_DIR)"
fi
killall WallpaperAgent idleassetsd 2>/dev/null || true
