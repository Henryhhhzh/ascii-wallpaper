#!/bin/bash
# Turns your own copy of the album cover (a square JPEG) into web/cover.js, which the
# wallpaper loads. The cover isn't included in this repo.
#   tools/make-cover.sh path/to/cover.jpg
set -euo pipefail
[ -f "${1:-}" ] || { echo "usage: tools/make-cover.sh path/to/cover.jpg"; exit 1; }
cd "$(dirname "$0")/.."
printf 'const COVER_IMAGE = "data:image/jpeg;base64,%s";\n' "$(base64 -i "$1" | tr -d '\n')" > web/cover.js
echo "wrote web/cover.js"
