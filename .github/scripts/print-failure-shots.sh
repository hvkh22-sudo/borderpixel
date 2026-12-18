#!/bin/sh
# Prints small JPEG copies of Maestro failure screenshots as base64 into the job log, so they can be
# read from the log alone (artifact downloads are not reachable from every environment).
# Usage: print-failure-shots.sh <maestro output dir> [<file name pattern> [<max shots>]]
#   With a pattern (a find -name glob, e.g. 'lost*-*.png'), prints the PNGs under the dir whose names
#   match it, in name order, instead of the failure screenshots: the B109 probe's lost-tap shots and
#   the B108 home-screen shots use this. At most <max shots> (default 50) are printed.
DIR="$1"
PATTERN="$2"
MAX="${3:-50}"
case "$MAX" in '' | *[!0-9]*) MAX=50 ;; esac
CONVERT=$(command -v magick || command -v convert || true)
list() {
  if [ -n "$PATTERN" ]; then
    find "$DIR" -type f -name "$PATTERN" | sort
    return
  fi
  # Maestro names its automatic failure screenshots "screenshot-<status>-<time>-(<flow>).png".
  # Maestro's own failure screenshots (in its output dirs, "screenshot-❌-…") come first, so the cap
  # below never drops the ones that explain a failed flow.
  find "$DIR" -name 'screenshot-*.png' -path '*/out*' | sort
  find "$DIR" -name '*.png' \( -path '*screenshot-*' -o -name 'last.png' -o -name 'launch.png' \) ! -path '*/out*' | sort
}
# Default cap: 50 (was 40). A green android-e2e run printed 35 (job 151409784803: 1 flow shot, 7 dark,
# 7 large-text, 9 Hebrew incl. both safe-zone shots, last.png, 10 Play); wave 7 adds 7 shots of the
# font-scale 2.0 tour (B86) and 2 record-screen shots of flow 03 (B85), 44 in all, which left no room
# under 40. 50 keeps 6 places for failure shots; each shot is about 27 KB of base64 in the log.
# Since N9 (2026-12-18) the 21 tour shots (dark, large text, font scale 2.0) are printed by
# android-e2e-extra instead (about 31 shots there with B107/B108), so android-e2e prints about 23.
[ -d "$DIR" ] || exit 0
list | head -n "$MAX" | while read -r f; do
  if [ -n "$CONVERT" ]; then
    "$CONVERT" "$f" -resize 360x -quality 60 /tmp/shot.jpg
  elif command -v sips >/dev/null 2>&1; then
    sips -s format jpeg -s formatOptions 50 -Z 800 "$f" --out /tmp/shot.jpg >/dev/null
  else
    cp "$f" /tmp/shot.jpg
  fi
  echo "=== SHOT-BEGIN $f"
  base64 < /tmp/shot.jpg | tr -d '\n'
  echo
  echo "=== SHOT-END"
done
