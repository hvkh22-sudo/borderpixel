#!/bin/sh
# Wider Android device coverage (ci job android-e2e-wide, one matrix entry per variant). NEW,
# NON-GATING: none of this has run on CI yet. Every check writes a result line to
# e2e-wide/<variant>/results.txt and the job summary; the script always exits 0.
#   api35   B67: API 35 phone (pixel_6). The app targets SDK 36, but android-e2e runs API 34, where
#           edge-to-edge is not enforced. Runs the core suite (the same selection as android-e2e) and
#           the screen tour (08), and reports where the header sits against the status bar.
#   tablet  B106: Pixel Tablet (API 34). Play lists the app on tablets, and only iPad layout is checked
#           so far. Runs the screen tour (08) in light and dark mode for review.
# Screenshots are copied to e2e-wide/<variant>/shots/screenshot-*.png and printed into the log by
# print-failure-shots.sh (small JPEGs); a human compares them (header and status bar on API 35,
# large-screen layout on the tablet). Promote a check to android-e2e.sh only after 5 passing CI runs.
# Run from promptly/ by reactivecircus/android-emulator-runner (emulator booted, test APK in ../apk).
# No `set -e`: every check and diagnostic runs whatever failed before it.

VARIANT=${1:?usage: android-e2e-wide.sh api35|tablet}
APP=app.promptly.placeholder
OUT=e2e-wide/$VARIANT
RESULTS=$OUT/results.txt
mkdir -p "$OUT/shots"
: > "$RESULTS"
result() { echo "$1: $2" | tee -a "$RESULTS"; }
FAILED_DIRS=""

summary() {
  echo "--- results ($VARIANT, non-gating)"
  cat "$RESULTS"
  if [ -n "$GITHUB_STEP_SUMMARY" ]; then
    { echo "### Wider Android devices: $VARIANT (new, non-gating)"; echo; sed 's/^/- /' "$RESULTS"; echo; } >> "$GITHUB_STEP_SUMMARY"
  fi
  grep -q -E ': (FAIL|INCONCLUSIVE)' "$RESULTS" && echo "::warning::android-e2e-wide ($VARIANT): some new checks did not pass (non-gating, see results)"
}

# The tour (08) with SHOT=<name>; one retry, as dark-android.sh does for configuration changes.
tour() {
  name=$1
  if maestro test -e SHOT="$name" .maestro/08-tour.yaml --test-output-dir "$OUT/out-$name" --debug-output "$OUT/debug-$name" \
    || { echo "tour $name: retrying once"; maestro test -e SHOT="$name" .maestro/08-tour.yaml --test-output-dir "$OUT/out-$name" --debug-output "$OUT/debug-$name"; }; then
    R=PASS
  else
    R="FAIL (non-gating)"
    adb exec-out screencap -p > "$OUT/shots/screenshot-tour-$name-failure.png"
    FAILED_DIRS="$FAILED_DIRS $OUT/debug-$name $OUT/out-$name"
  fi
  N=0
  for f in $(find "$OUT/out-$name" screenshots -name "08-$name-*.png" 2>/dev/null | sort -u); do
    cp "$f" "$OUT/shots/screenshot-$(basename "$f")" && N=$((N + 1))
  done
  result "tour 08 ($name)" "$R, $N screenshot(s) for review"
}

# --- Setup ---
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 3; done
echo "--- device: API $(adb shell getprop ro.build.version.sdk | tr -d '\r'), $(adb shell wm size | tr -d '\r'), $(adb shell wm density | tr -d '\r')"
if ! adb install -r ../apk/*.apk; then
  result "setup" "FAIL (the test APK did not install; nothing below ran)"
  summary
  exit 0
fi
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
adb shell input keyevent KEYCODE_HOME
adb logcat -c
(adb logcat -v time > "$OUT/logcat.txt" &)

case "$VARIANT" in
  api35)
    echo "--- B67: core suite on API 35 (non-gating)"
    if maestro test .maestro/ --exclude-tags camera,hebrew,tour,store,selftest,new --test-output-dir "$OUT/out-core" --debug-output "$OUT/debug-core"; then
      result "core suite on API 35" "PASS"
    else
      result "core suite on API 35" "FAIL (non-gating)"
      FAILED_DIRS="$FAILED_DIRS $OUT/debug-core $OUT/out-core"
    fi
    echo "--- B67: screen tour on API 35 (light)"
    tour api35
    # Header vs status bar on Home (edge-to-edge): the top of the Settings button (home-settings) must
    # be below the status bar's bottom edge. Report only; the screenshots are the evidence.
    echo "--- B67: header vs status bar on Home"
    # The tour above finished onboarding, so a fresh launch opens Home. Polls for it (at most 60 s).
    adb shell am force-stop "$APP"
    adb shell monkey -p "$APP" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
    t0=$(date +%s)
    until adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb shell cat /sdcard/ui.xml | grep -q 'resource-id="home-settings"'; do
      [ $(( $(date +%s) - t0 )) -ge 60 ] && { echo "  Home (home-settings) not on screen after 60 s"; break; }
      sleep 2
    done
    adb exec-out screencap -p > "$OUT/shots/screenshot-api35-home-insets.png"
    TOP=$(adb shell cat /sdcard/ui.xml | grep -o -E 'resource-id="home-settings"[^>]*bounds="\[[0-9]+,[0-9]+\]' | grep -o -E '\[[0-9]+,[0-9]+\]$' | tr -d '[]' | cut -d, -f2)
    BAR=$(adb shell dumpsys window | tr -d '\r' | grep -o -E 'type=statusBars frame=\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | head -n 1 | grep -o -E '\]\[[0-9]+,[0-9]+\]' | tr -d '[]' | cut -d, -f2)
    echo "  home-settings top: ${TOP:-?} px; status bar bottom: ${BAR:-?} px"
    if [ -z "$TOP" ] || [ -z "$BAR" ]; then
      result "header below the status bar (API 35)" "INCONCLUSIVE (home-settings top: ${TOP:-not found}, status bar bottom: ${BAR:-not found}; see screenshot-api35-home-insets)"
    elif [ "$TOP" -ge "$BAR" ]; then
      result "header below the status bar (API 35)" "PASS (home-settings top $TOP px >= status bar bottom $BAR px)"
    else
      result "header below the status bar (API 35)" "FAIL (non-gating; home-settings top $TOP px is under the status bar, bottom $BAR px)"
    fi
    ;;
  tablet)
    echo "--- B106: screen tour on a tablet (light, then dark)"
    tour tablet-light
    adb shell cmd uimode night yes ; sleep 3
    tour tablet-dark
    adb shell cmd uimode night no
    ;;
  *)
    result "setup" "FAIL (unknown variant $VARIANT)"
    ;;
esac

# --- Diagnostics (always) ---
# ImageMagick shrinks the printed screenshots; it was installed in the background (host-tools.sh).
sh ../.github/scripts/host-tools.sh wait 600
echo "--- crash lines naming $APP (reported)"
APP_RE=$(printf '%s' "$APP" | sed 's/\./\\./g')
grep -E "FATAL EXCEPTION|E/AndroidRuntime|Fatal signal|F/DEBUG|Process $APP_RE .* has died" "$OUT/logcat.txt" 2>/dev/null \
  | grep -E "(Cmdline|Process): $APP_RE([^A-Za-z0-9._]|\$)|Process $APP_RE .* has died" | tail -n 60
sh ../.github/scripts/print-failure-shots.sh "$OUT"
# Word splitting intended: a list of dirs without spaces.
# shellcheck disable=SC2086
[ -n "$FAILED_DIRS" ] && sh ../.github/scripts/print-e2e-diagnostics.sh $FAILED_DIRS
summary
exit 0
