#!/bin/sh
# Android e2e on the emulator: the whole sequence of the android-e2e job in promptly-ci.yml.
# Run from promptly/ by reactivecircus/android-emulator-runner (emulator booted, test APK in ../apk).
# The runner executes each line of its `script:` on its own, so this used to be one 1748-character
# line (B43). Same steps and log sections as that line; the exit code adds the B46 check and the B45 gates.
#
# Exit code:
#   - a failed install, `logcat -c` or HOME keyevent ends the script at once (each was its own runner
#     line before, and a failed runner line ended the step);
#   - otherwise Maestro's exit code for the core flows;
#   - when the core flows passed: 1 if our app's process died before the end of the core suite (B46;
#     the capture starts with the buffer kept since `logcat -c`, so the smoke step counts too);
#   - then 1 if a group promoted to gating in B45 failed or did not run: camera flows 03, 04 and 18,
#     Hebrew 07 and Hebrew 01/10/15, safe-zone 19 (he, en) and the media self-test (flow 16, its app
#     report and the host check), and since 2026-12-15 the flows tagged `new` as one group (new-flows),
#     camera flow 05 and Hebrew 06. Store is reported only.
# The dark and large-text tours (dark-android.sh) and the cold start time (startup-android.sh) run in
# android-e2e-extra.sh since N9 (2026-12-18): this job used 48-53 of its 60 minutes with them.
# No `set -e`: every diagnostic below must run whatever failed before it.

APP=com.borderpixel.teleprompter
# Crash lines of any process (printed for context, as before).
CRASH="FATAL EXCEPTION|E/AndroidRuntime|Fatal signal|F/DEBUG|Process $APP .* has died"
# Crash lines that name our app's process (Java crash "Process: <pkg>", native tombstone
# "Cmdline: <pkg>", ActivityManager "Process <pkg> (pid N) has died"). Same idea as
# stress-camera.sh: the emulator's own apps (Google search, WebView) crash now and then too.
APP_RE=$(printf '%s' "$APP" | sed 's/\./\\./g')
OURS="(Cmdline|Process): $APP_RE([^A-Za-z0-9._]|\$)|Process $APP_RE .* has died"

# B45: groups promoted to gating write their result (0 = pass) to e2e/gates/<name>; this script and
# hebrew-android.sh / selftest-android.sh write them, and the end of this script folds them into the
# exit code. A gate file that is missing at the end counts as a failure (the group did not run).
GATES="camera-03-record-timed camera-04-captions camera-05-export camera-18-best-take hebrew-07 hebrew-01-first-run hebrew-06-paywall hebrew-10-ai-hidden hebrew-15-settings-persist safe-zone-he safe-zone-en selftest new-flows"
gate() { mkdir -p e2e/gates && echo "$2" > "e2e/gates/$1"; }
rm -rf e2e/gates

# B60: bounded waits on a condition instead of fixed sleeps (30 s after install, 25 s after launch),
# and no cold-start loop here: startup-android.sh measures cold start (5 runs, median) in the
# android-e2e-extra job (N9). Neither
# wait decides the exit code: a wait that runs out prints a ::warning:: and the script goes on, as the
# fixed sleeps did; the core flows then pass or fail on their own (shared/launch.yaml waits up to 90 s).
# wait_for <seconds> <description> <command...>: polls every 2 s; prints how long it took.
wait_for() {
  limit=$1 ; what=$2 ; shift 2
  t0=$(date +%s)
  while ! "$@" >/dev/null 2>&1; do
    if [ $(( $(date +%s) - t0 )) -ge "$limit" ]; then
      echo "::warning::android-e2e: $what not reached after ${limit}s (going on, as with the old fixed sleep)"
      return 1
    fi
    sleep 2
  done
  echo "$what after $(( $(date +%s) - t0 ))s"
}
booted() { [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; }
# The app's own window is on screen: a node of our package in the hierarchy dump.
app_on_screen() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb shell cat /sdcard/ui.xml | grep -q "package=\"$APP\""
}

adb install -r ../apk/*.apk || exit $?
mkdir -p e2e && adb logcat -c || exit $?
adb shell settings put global hide_error_dialogs 1
wait_for 120 "boot completed" booted
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
adb shell input keyevent KEYCODE_HOME || exit $?

adb shell monkey -p "$APP" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
wait_for 60 "app process running" adb shell pidof "$APP"
wait_for 60 "app window on screen" app_on_screen
echo "--- smoke: process" ; adb shell pidof "$APP" || echo "NOT RUNNING"
echo "--- smoke: on-screen text"
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml | grep -o -E '(text|resource-id)="[^"]+"' | head -60
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 ; sleep 3
echo "--- smoke: after dismissing system dialogs"
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml | grep -o -E '(text|resource-id)="[^"]+"' | head -40

echo "--- smoke: crashes / JS errors"
adb logcat -d -v brief | grep -E 'FATAL|AndroidRuntime|ReactNativeJS|ReactNative|SoLoader|Expo|com.borderpixel.teleprompter|Unable|Exception' | grep -v -E 'GoogleApiManager|Finsky' | tail -n 150

# --- core flows (gating)
(adb logcat -v time > e2e/logcat.txt &)
maestro test .maestro/ --exclude-tags camera,hebrew,tour,store,selftest,new --format junit --output e2e/report.xml --test-output-dir e2e/out --debug-output e2e/debug
echo $? > e2e/core-exit
# End of the core suite in the running logcat capture (B46 reads lines 1..N; line 1 is the oldest line
# kept since `logcat -c`, so the smoke step is in that window too). A short pause lets the
# capture catch up with the last flow; it is not a retry or a wait for the app.
sleep 3
wc -l < e2e/logcat.txt | tr -d ' ' > e2e/core-logcat-lines
# ImageMagick and ffmpeg were installed in the background from the job's start (host-tools.sh); the
# steps from here on use them (Play screenshots, previews, the self-test host check). After about 25
# minutes this normally returns at once. Capped at 300 s: the job had about 10 of its 60 minutes to
# spare before N9 moved the tours and the cold start out (about 5.5 min), so a longer wait could end it
# at the timeout with no results; past the cap the flows go on and only what needs a missing tool
# fails (the self-test host check).
sh ../.github/scripts/host-tools.sh wait 300

# --- camera flows (the emulator camera is a virtual scene)
# B45: 03, 04 and 18 gate (folded into the exit at the end); evidence and run IDs are in
# docs/plans/2026-12-13-e2e-gating-tally.md; 05 since 2026-12-15. The single retry is the one this loop
# always had; a gated flow that needed it prints a ::warning:: so flakiness stays visible.
# B63: each run also writes Maestro JUnit under e2e/junit/ (a retry to <name>.retry.xml) for the
# per-flow table that e2e-summary.py puts in the job summary at the end. Report only.
rm -rf e2e/junit ; mkdir -p e2e/junit
for f in 03-record-timed 04-captions 05-export 18-best-take; do
  KIND=gating
  maestro test .maestro/$f.yaml --format junit --output "e2e/junit/camera-$f.xml" --test-output-dir e2e/out-camera
  RC=$?
  if [ "$RC" -ne 0 ]; then
    echo "camera flow $f: retrying once"
    maestro test .maestro/$f.yaml --format junit --output "e2e/junit/camera-$f.retry.xml" --test-output-dir e2e/out-camera
    RC=$?
    if [ "$RC" -eq 0 ] && [ "$KIND" = gating ]; then echo "::warning::camera flow $f passed only on its retry"; fi
  fi
  if [ "$RC" -ne 0 ]; then
    echo "camera flow $f failed ($KIND)"
    mkdir -p e2e/camera
    adb exec-out screencap -p > e2e/camera/screenshot-$f-failure.png
    echo "--- crash lines (logcat)"
    grep -E "FATAL EXCEPTION|E/AndroidRuntime|Fatal signal|F/DEBUG|ANR in|Process $APP .* has died" e2e/logcat.txt | tail -n 150 || true
  fi
  [ "$KIND" = gating ] && gate "camera-$f" "$RC"
done
# B85 (report only): flow 03's record-screen shots (camera ready, recording) under e2e/camera/, so
# print-failure-shots.sh prints them: the footnote and timer pills over the emulator's camera scene
# can then be reviewed from the job log. Emulator only, not a phone.
mkdir -p e2e/camera
find e2e/out-camera screenshots \( -name '03-1-camera-ready.png' -o -name '03-3-recording.png' \) 2>/dev/null \
  | while read -r f; do cp "$f" "e2e/camera/screenshot-$(basename "$f")"; done

# Gating on Android since 2026-12-15 (gate new-flows): every Android run since each flow's last change
# passed, 6 to 11 runs (docs/plans/2026-12-13-e2e-gating-tally.md). Same step, order and state as those
# runs, no retry. On iOS they gate too since 2026-12-16, 06-paywall-links since 2026-12-20 (ios-e2e.sh).
echo "--- new flows (tag new, gating on Android)"
# Any flow with a `- new` list item (any indentation, quoted or with an inline # comment, as Maestro
# reads tags; junit-gate.py reads them the same way).
if grep -qE "^[[:space:]]*-[[:space:]]+[\"']?new[\"']?[[:space:]]*(#.*)?\$" .maestro/*.yaml; then
  if maestro test .maestro/ --include-tags new --format junit --output e2e/junit/new.xml --test-output-dir e2e/out-new; then
    echo "new flows: PASS"
    gate new-flows 0
    # Steps close to their timeout or slow taps, from the passing run (the data a timeout change needs).
    sh ../.github/scripts/print-e2e-diagnostics.sh --timings-only e2e/out-new
  else
    echo "new flows: FAIL (gating)"
    gate new-flows 1
    sh ../.github/scripts/print-e2e-diagnostics.sh e2e/out-new
  fi
else
  # Nothing tagged new any more (all moved into the core run): nothing for this gate to check.
  echo "no flows tagged new"
  gate new-flows 0
fi
adb exec-out screencap -p > e2e/last.png
# B87 (unlabeled clickables, report only) runs in android-e2e-extra.sh: here it pushed this gating job
# to 56.2 of its 60 minutes (71b6e9d).

sh ../.github/scripts/play-store-android.sh
sh ../.github/scripts/hebrew-android.sh
# N9: the dark and large-text tours (dark-android.sh, about 4.5 min) and the cold start time
# (startup-android.sh) run in android-e2e-extra.sh, report only as before.
echo "--- app crashes during the whole run (logcat)"
grep -E "$CRASH" e2e/logcat.txt | tail -n 200 || true
sh ../.github/scripts/android-crash-report.sh
# Last of the emulator steps: it runs `adb root`, which restarts adbd.
sh ../.github/scripts/selftest-android.sh
sh ../.github/scripts/print-failure-shots.sh e2e
sh ../.github/scripts/print-e2e-diagnostics.sh e2e/debug e2e/out e2e/out-camera

# --- B46: our app's process must not die during the core suite (gating).
# Counted lines must match $CRASH (as printed above for the whole run) and name our app. Evidence
# before gating: that whole-run print was empty in all 9 android-e2e runs from 48391600374 to
# 49156879026, so this check would have passed in each. Deaths after the core suite (camera,
# new flows, Play, Hebrew, self-test) are counted and printed but do not fail the job.
echo "--- app process deaths in the core suite (gating) and after it (reported)"
ours() { grep -E "$CRASH" | grep -E "$OURS"; }
# No capture means nothing was checked: fail rather than pass on no data (it was there in every run so far).
LOGCAT_OK=1
[ -s e2e/logcat.txt ] || { echo "::error::e2e/logcat.txt is missing or empty: the app-crash check had nothing to read."; LOGCAT_OK=0; }
ALL_DEATHS=$(ours < e2e/logcat.txt | grep -c . || true)
CORE_LINES=$(cat e2e/core-logcat-lines 2>/dev/null)
case "$CORE_LINES" in
  '' | *[!0-9]*)
    # Stricter, not weaker: without the core-suite boundary the whole capture counts.
    echo "::warning::Could not read where the core suite ends in e2e/logcat.txt; counting the whole capture."
    CORE_LINES=$(wc -l < e2e/logcat.txt 2>/dev/null | tr -d ' ')
    CORE_DEATHS=$ALL_DEATHS ;;
  *)
    CORE_DEATHS=$(head -n "$CORE_LINES" e2e/logcat.txt | ours | grep -c . || true) ;;
esac
CORE_DEATHS=${CORE_DEATHS:-0} ; ALL_DEATHS=${ALL_DEATHS:-0}
echo "core suite: $CORE_DEATHS crash line(s) naming $APP (logcat lines 1-${CORE_LINES:-?})"
echo "after the core suite (non-gating): $((ALL_DEATHS - CORE_DEATHS)) crash line(s) naming $APP"
[ "$CORE_DEATHS" -gt 0 ] && head -n "${CORE_LINES:-0}" e2e/logcat.txt | ours | tail -n 40

# --- B45: groups promoted to gating (the GATES list: camera 03/04/05/18, Hebrew 07/01/06/10/15,
# safe-zone he/en, self-test, new flows).
echo "--- promoted groups (gating since B45; 0 = pass)"
GATES_FAILED=""
for g in $GATES; do
  v=$(cat "e2e/gates/$g" 2>/dev/null)
  case "$v" in
    0) echo "  $g: PASS" ;;
    '') echo "  $g: DID NOT RUN"; GATES_FAILED="$GATES_FAILED $g" ;;
    *) echo "  $g: FAIL ($v)"; GATES_FAILED="$GATES_FAILED $g" ;;
  esac
done

# --- B63 / B70: results table in the job summary and screenshot checks (report only: they print
# ::warning:: lines and never change the exit code decided below).
echo "--- results summary (report only)"
python3 ../.github/scripts/e2e-summary.py --platform Android \
  --junit core:gating:e2e/report.xml \
  --junit camera:gating:e2e/junit/camera-03-record-timed.xml \
  --junit camera:gating:e2e/junit/camera-04-captions.xml \
  --junit camera:gating:e2e/junit/camera-05-export.xml \
  --junit camera:gating:e2e/junit/camera-18-best-take.xml \
  --junit new:gating:e2e/junit/new.xml \
  --gates e2e/gates --gate-names "$GATES" \
  || echo "::warning::e2e-summary.py failed (report only)"
# Flow 19's screenshots (copied by hebrew-android.sh): the wide band must be on the physical right.
python3 ../.github/scripts/safe-zone-side.py e2e/he/screenshot-19-safe-zone-he.png e2e/he/screenshot-19-safe-zone-en.png \
  || echo "::warning::safe-zone-side.py failed (report only)"

CODE=$(cat e2e/core-exit 2>/dev/null)
case "$CODE" in '' | *[!0-9]*) echo "::error::e2e/core-exit is missing or not a number"; exit 1 ;; esac
[ "$CODE" -ne 0 ] && exit "$CODE"
[ "$LOGCAT_OK" = 1 ] || exit 1
if [ "$CORE_DEATHS" -gt 0 ]; then
  echo "::error::$APP crashed or its process died during the core suite ($CORE_DEATHS line(s) in e2e/logcat.txt), although the flows passed."
  exit 1
fi
if [ -n "$GATES_FAILED" ]; then
  echo "::error::promoted e2e group(s) failed or did not run:$GATES_FAILED (see the log sections above)"
  exit 1
fi
exit 0
