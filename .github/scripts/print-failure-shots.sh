#!/bin/sh
# Prints small JPEG copies of Maestro failure screenshots as base64 into the job log, so they can be
# read from the log alone (artifact downloads are not reachable from every environment).
# Usage: print-failure-shots.sh <maestro output dir>
DIR="$1"
CONVERT=$(command -v magick || command -v convert || true)
# Maestro names its automatic failure screenshots "screenshot-<status>-<time>-(<flow>).png".
# Maestro's own failure screenshots (in its output dirs, "screenshot-❌-…") come first, so the cap
# below never drops the ones that explain a failed flow.
# Cap: 50 (was 40). A green android-e2e run printed 35 (job 151409784803: 1 flow shot, 7 dark, 7
# large-text, 9 Hebrew incl. both safe-zone shots, last.png, 10 Play); wave 7 adds 7 shots of the
# font-scale 2.0 tour (B86) and 2 record-screen shots of flow 03 (B85), 44 in all, which left no room
# under 40. 50 keeps 6 places for failure shots; each shot is about 27 KB of base64 in the log.
{
  find "$DIR" -name 'screenshot-*.png' -path '*/out*' | sort
  find "$DIR" -name '*.png' \( -path '*screenshot-*' -o -name 'last.png' -o -name 'launch.png' \) ! -path '*/out*' | sort
} | head -n 50 | while read -r f; do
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
