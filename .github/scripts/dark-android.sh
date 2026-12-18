#!/bin/sh
# Runs the screen tour (08) on the emulator in dark mode, then with large text (font scale 1.3, then 2.0),
# and copies its screenshots under <out dir> (default e2e) so print-failure-shots.sh prints them.
# Report only (always exits 0). Usage: dark-android.sh [<out dir>]
# Since N9 (2026-12-18) android-e2e-extra.sh runs it with its own dir (e2e-extra): in android-e2e it
# took about 4.5 of the 48-53 minutes that job used of its 60.
OUT=${1:-e2e}
echo "--- Dark mode tour (08)"
adb shell cmd uimode night yes ; sleep 3
mkdir -p "$OUT/dark"
# A configuration change (night mode, font scale) can restart the app slowly: one retry.
maestro test -e SHOT=dark .maestro/08-tour.yaml --test-output-dir "$OUT/out-dark" \
  || { echo "Dark tour: retrying once"; maestro test -e SHOT=dark .maestro/08-tour.yaml --test-output-dir "$OUT/out-dark"; } \
  || echo "Dark tour failed (report only)"
find "$OUT/out-dark" screenshots -name '08-dark-*.png' 2>/dev/null | while read -r f; do cp "$f" "$OUT/dark/screenshot-$(basename "$f")"; done
adb shell cmd uimode night no
echo "--- Large text tour (08, font scale 1.3)"
adb shell settings put system font_scale 1.3 ; sleep 3
mkdir -p "$OUT/bigfont"
maestro test -e SHOT=bigfont .maestro/08-tour.yaml --test-output-dir "$OUT/out-bigfont" \
  || { echo "Large text tour: retrying once"; maestro test -e SHOT=bigfont .maestro/08-tour.yaml --test-output-dir "$OUT/out-bigfont"; } \
  || echo "Large text tour failed (report only)"
find "$OUT/out-bigfont" screenshots -name '08-bigfont-*.png' 2>/dev/null | while read -r f; do cp "$f" "$OUT/bigfont/screenshot-$(basename "$f")"; done
# B86: the same tour at font scale 2.0 (200 %, audit check 7: Prepare, the paywall's fixed purchase
# area). Added next to the 1.3 run, not instead of it; shots 08-font2x-* in <out dir>/font2x. Report only.
echo "--- Large text tour (08, font scale 2.0)"
adb shell settings put system font_scale 2.0 ; sleep 3
mkdir -p "$OUT/font2x"
maestro test -e SHOT=font2x .maestro/08-tour.yaml --test-output-dir "$OUT/out-font2x" \
  || { echo "Large text tour 2.0: retrying once"; maestro test -e SHOT=font2x .maestro/08-tour.yaml --test-output-dir "$OUT/out-font2x"; } \
  || echo "Large text tour 2.0 failed (report only)"
find "$OUT/out-font2x" screenshots -name '08-font2x-*.png' 2>/dev/null | while read -r f; do cp "$f" "$OUT/font2x/screenshot-$(basename "$f")"; done
adb shell settings put system font_scale 1.0
exit 0
