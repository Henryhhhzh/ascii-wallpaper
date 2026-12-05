#!/bin/bash
# Traces the swirls of your copy of the cover (a square JPEG) into web/traced-swirls.js, so the
# coded cover's stripes follow the cover's exactly. Like the cover, the result stays out of git.
#   tools/trace-cover.sh path/to/cover.jpg
# The first run sets up numpy and Pillow in tools/.venv.
set -euo pipefail
[ -f "${1:-}" ] || { echo "usage: tools/trace-cover.sh path/to/cover.jpg"; exit 1; }
cd "$(dirname "$0")/.."
if [ ! -x tools/.venv/bin/python ]; then
  python3 -m venv tools/.venv
  tools/.venv/bin/pip install --quiet --disable-pip-version-check numpy pillow
fi
tools/.venv/bin/python tools/trace-cover.py "$1" web/traced-swirls.js
