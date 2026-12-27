#!/bin/sh
# Extra Android e2e checks on the emulator (ci job android-e2e-extra). A job of its own on a second
# emulator, because android-e2e has no spare time. Every check prints a result line, collected in
# e2e-extra/results.txt and the job summary.
#
# Exit code (N1, 2026-12-18): B51 (both checks), B53, B54, B55 and B56 (each import) gate the job. They
# passed in 10 to 14 consecutive CI runs (jobs 152758190164 to 153349778564, runs 49600704394 to
# 49773486685; promotion rule: 5, docs/plans/2026-12-13-e2e-gating-tally.md). Each writes its result
# (0 = pass) to e2e-extra/gates/<name> from its result line; the script exits 1 when a gated check
# printed anything but PASS (FAIL, or INCONCLUSIVE for B55), printed no result line (DID NOT RUN), or
# the test APK did not install. B107, B108, B87, VF-E2E, the dark and large-text tours and the cold
# start time are reported only. B55 stays emulator evidence only (the real-device check F12 is still open).
#   B51  camera and microphone refused: the in-app permission screen, refuse the system dialog, Back
#        (.maestro/extra/permission-denied-camera.yaml); save to Photos with no media-library
#        permission (media-permission-save.yaml) and no crash.
#   B53  backup round-trip: create a script, `bmgr backupnow`, `pm clear`, `bmgr restore`, the script
#        is back (backup-before/after.yaml); a file in the app's cache (excluded by Auto Backup) is not.
#   B54  app killed (SIGKILL) mid-recording: Home shows the recovered-takes notice and the Takes list
#        has the take (kill-recording-start/after.yaml); ffprobe on the recovered file is reported.
#   B55  prompter overlay absent from the recorded file: overlay-check.py compares the recorded frames
#        with a screenshot taken while recording (overlay-marker-record.yaml). Emulator evidence only.
#   B56  import through the real file picker (DocumentsUI): .txt and .md from Create, and a backup
#        file twice from Settings › Privacy (the second import adds nothing) (import-*.yaml).
#   B107 dark-mode screenshots of Prepare, Record, the take preview and the export sheet (the dark tour
#        skips the camera screens) (dark-record-take.yaml). For human review.
#   B108 the app icon in the launcher (home screen and app drawer), light and dark, with a zoomed crop
#        of the icon. For human review; the check only finds the "Promptly" label in the drawer.
#   B87  clickables without an accessibility label on Home, Setup, Record and Settings
#        (a11y-hierarchy-android.sh, capped at 300 s; report only). Ran in android-e2e before.
#   VF-E2E a Voice Follow take (voice-follow-take.yaml, 2026-12-18): Setup › Voice Follow, record about
#        6 to 11 s, Stop; the record screen with the status pill while recording and the take screen are
#        printed as SHOT blocks (e2e-extra/vf), with whether the saved take has an audio stream (ffprobe)
#        and the app's speech/mux diagnostics codes (read from its SQLite kv). The first e2e run of the
#        Android Voice Follow finalize path (video-only camera, recognizer audio, finalizeTake mux).
#        The job's emulator has -noaudio and nobody speaks: a recognizer error there is recorded as the
#        finding (INCONCLUSIVE when the take was saved without sound after one), never worked around.
#        Also INCONCLUSIVE, not FAIL: no Voice Follow on Setup, the paywall, ffprobe not installed, and a
#        flow stopped by the time budget (the app may still be recording then).
#        Report only, not in GATES; runs after B87 within the time budget. No claim about recognition.
#   Tours: the screen tour (08) in dark mode and at font scale 1.3 and 2.0 (dark-android.sh, shots under
#        e2e-extra/dark, bigfont, font2x), and the cold start time (startup-android.sh, median of 5).
#        Report only. Moved here from android-e2e (N9), which used 48-53 of its 60 minutes.
# Run from promptly/ by reactivecircus/android-emulator-runner (emulator booted, test APK in ../apk).
# Needs ffmpeg/ffprobe on the host (installed in the background by the job; see host-tools.sh). The
# emulator image allows `adb root`, which is used to kill the app process and to read its files; it
# runs first, because it restarts adbd.
# No `set -e`: every check and diagnostic runs whatever failed before it.

APP=com.borderpixel.teleprompter
DATA=/data/data/$APP
OUT=e2e-extra
RESULTS=$OUT/results.txt
APP_RE=$(printf '%s' "$APP" | sed 's/\./\\./g')
# Crash lines that name our app (same patterns as the B46 check in android-e2e.sh).
CRASH="FATAL EXCEPTION|E/AndroidRuntime|Fatal signal|F/DEBUG|Process $APP_RE .* has died"
OURS="(Cmdline|Process): $APP_RE([^A-Za-z0-9._]|\$)|Process $APP_RE .* has died"
mkdir -p "$OUT"
: > "$RESULTS"
rm -rf "$OUT/gates"

# N1: the gated checks, by gate name. result() writes the gate file of a gated check from its result
# line (PASS = 0, anything else = 1); a gate file that is missing at the end counts as a failure.
GATES="b51-camera b51-media b53-backup b54-killed b55-overlay b56-import-txt b56-import-md b56-import-backup"
gate_name() {
  case "$1" in
    "B51 camera/mic refused") echo b51-camera ;;
    "B51 save without media permission") echo b51-media ;;
    "B53 backup round-trip") echo b53-backup ;;
    "B54 killed mid-recording") echo b54-killed ;;
    "B55 overlay absent") echo b55-overlay ;;
    "B56 import txt") echo b56-import-txt ;;
    "B56 import md") echo b56-import-md ;;
    "B56 import backup") echo b56-import-backup ;;
  esac
}
result() {
  echo "$1: $2" | tee -a "$RESULTS"
  g=$(gate_name "$1")
  [ -n "$g" ] || return 0
  case "$2" in PASS*) v=0 ;; *) v=1 ;; esac
  mkdir -p "$OUT/gates" && echo "$v" > "$OUT/gates/$g"
}
# Maestro flow with its own output dirs; on failure a screenshot named for print-failure-shots.sh.
# An optional third argument caps the flow at that many seconds (`timeout`; report-only steps).
# FLOW_RC: the flow's exit status (124 or 137: stopped by that cap).
flow() {
  name=$1 ; file=$2
  if [ -n "$3" ]; then set -- timeout -k 20 "$3"; else set --; fi
  FLOW_LOG0=$(logcat_lines)
  "$@" maestro test "$file" --test-output-dir "$OUT/out-$name" --debug-output "$OUT/debug-$name"
  FLOW_RC=$?
  [ "$FLOW_RC" -eq 0 ] && return 0
  adb exec-out screencap -p > "$OUT/screenshot-$name-failure.png"
  FAILED_DIRS="$FAILED_DIRS $OUT/debug-$name $OUT/out-$name"
  # NEW-splash (b54-start on 6abe182, after Hebrew 01 on 9de22aa): the app sat on its splash for the
  # whole 90 s launch wait with no crash line, and the log had nothing else from that window. Keep this
  # flow's app-start, JS and ANR lines (logcat -v time format) for the diagnostics at the end.
  tail -n "+$(( ${FLOW_LOG0:-0} + 1 ))" "$OUT/logcat.txt" 2>/dev/null | grep -E "$FLOW_LOG_RE" | tail -n 120 > "$OUT/logcat-$name.txt"
  FAILED_LOGS="$FAILED_LOGS $name"
  return 1
}
FAILED_DIRS=""
FAILED_LOGS=""
FLOW_LOG_RE="ActivityTaskManager.*(START|Displayed)|ActivityManager.*(Start proc|Killing|Process )|ANR in|ReactNativeJS|ReactNative|AndroidRuntime|SplashScreen|Choreographer.*Skipped|app\\.promptly\\.placeholder|Destroy timeout of remove-task|TestRunner|dev\\.mobile\\.maestro"
# Time budget for the report-only steps after the gated ones (B107, B87, VF-E2E, the tours, the cold start):
# they share a deadline EXTRA_DEADLINE_S seconds (default 2100 = 35 min) after this script started.
# Each runs under `timeout` with what is left (or its own cap, if smaller) and is skipped, with a
# SKIPPED result line, when fewer than EXTRA_MIN_LEFT_S (default 60) seconds are left; `timeout -k 20`
# also kills a step that ignores SIGTERM. So a slow or hanging tour, or an apt stall at the host-tools
# wait, does not push the job past its 45-minute limit once every gate is decided (the runner would
# kill the script before the gate table and exit code), as long as setup before the script and the
# upload after it stay under about 9 min together: measured 1.7-2.0 min and about 0.5 min (runs up to
# 49773486685), so the worst case is about 38 of 45 min. The deadline counts from the script's start.
T0=$(date +%s)
DEADLINE_S=${EXTRA_DEADLINE_S:-2100}
MIN_LEFT_S=${EXTRA_MIN_LEFT_S:-60}
left() { echo $(( DEADLINE_S - ($(date +%s) - T0) )); }
# capped N: N, or the seconds left if fewer; never below 1 (`timeout 0` would mean no limit).
capped() {
  l=$(left)
  if [ "$l" -lt 1 ]; then echo 1; elif [ "$l" -lt "$1" ]; then echo "$l"; else echo "$1"; fi
}
# in_budget <result label>: true when a report-only step may start; else writes its SKIPPED line.
in_budget() {
  [ "$(left)" -ge "$MIN_LEFT_S" ] && return 0
  result "$1" "SKIPPED (time budget: fewer than ${MIN_LEFT_S} s left of ${DEADLINE_S} s; report only)"
  echo "::warning::android-e2e-extra: '$1' skipped, the time budget is used up (report only)"
  return 1
}
logcat_lines() { wc -l < "$OUT/logcat.txt" 2>/dev/null | tr -d ' '; }
# Crash lines naming our app in the capture after line $1.
crashes_since() { tail -n "+$(( ${1:-0} + 1 ))" "$OUT/logcat.txt" 2>/dev/null | grep -E "$CRASH" | grep -c -E "$OURS"; }
newest_take() { adb shell "ls -t $DATA/files/recordings/*.mp4 2>/dev/null | head -n 1" | tr -d '\r'; }
probe() {
  command -v ffprobe >/dev/null 2>&1 || { echo "NOT CHECKED (ffprobe not installed)"; return; }
  if ffprobe -v error -show_entries format=duration:stream=codec_type,width,height -of compact "$1" > "$1.probe.txt" 2>&1; then
    echo "PLAYABLE ($(tr '\n' ' ' < "$1.probe.txt"))"
  else
    echo "NOT PLAYABLE (ffprobe: $(head -n 1 "$1.probe.txt"))"
  fi
}

# Results, job summary and the exit code: the gate table for the gated checks (N1).
finish() {
  echo "--- results"
  cat "$RESULTS"
  echo "--- gated checks (since N1; 0 = pass)"
  GATES_FAILED=""
  for g in $GATES; do
    v=$(cat "$OUT/gates/$g" 2>/dev/null)
    case "$v" in
      0) echo "  $g: PASS" ;;
      '') echo "  $g: DID NOT RUN"; GATES_FAILED="$GATES_FAILED $g" ;;
      *) echo "  $g: FAIL ($v)"; GATES_FAILED="$GATES_FAILED $g" ;;
    esac
  done
  if [ -n "$GITHUB_STEP_SUMMARY" ]; then
    { echo "### Extra Android e2e checks (B51, B53-B56 gating; the rest report only)"; echo; sed 's/^/- /' "$RESULTS"; echo; } >> "$GITHUB_STEP_SUMMARY"
  fi
  # Gate table and screenshot counts in the job summary (report only; never changes the exit code).
  python3 ../.github/scripts/e2e-summary.py --platform "Android (extra)" \
    --gates "$OUT/gates" --gate-names "$GATES" \
    --shots "dark tour:$OUT/dark:.maestro/08-tour.yaml" \
    --shots "large-text tour:$OUT/bigfont:.maestro/08-tour.yaml" \
    --shots "large-text tour 2.0:$OUT/font2x:.maestro/08-tour.yaml" \
    || echo "::warning::e2e-summary.py failed (report only)"
  grep -q -E ': (FAIL|INCONCLUSIVE)' "$RESULTS" && echo "::warning::android-e2e-extra: some checks did not pass (see results)"
  if [ -n "$GATES_FAILED" ]; then
    echo "::error::android-e2e-extra: gated check(s) failed or did not run:$GATES_FAILED (see the results above)"
    exit 1
  fi
  exit 0
}

# --- Setup ---
adb root >/dev/null 2>&1 ; sleep 3 ; adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 3; done
if ! adb install -r ../apk/*.apk; then
  result "setup" "FAIL (the test APK did not install; nothing below ran)"
  echo "::error::android-e2e-extra: the test APK did not install, so the gated checks did not run"
  finish
fi
adb shell settings put global hide_error_dialogs 1 ; sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
adb shell input keyevent KEYCODE_HOME
adb logcat -c
(adb logcat -v time > "$OUT/logcat.txt" &)

# --- B108: app icon in the launcher, light and dark ---
echo "--- B108: app icon in the launcher (light and dark; for review, report only)"
mkdir -p "$OUT/b108"
# ImageMagick (zoomed icon crop only) comes from the background install (host-tools.sh); a short wait,
# since without it only the crop is skipped. B54 waits longer, for ffprobe.
sh ../.github/scripts/host-tools.sh wait 120
CONVERT=$(command -v magick || command -v convert || true)
SIZE=$(adb shell wm size | tr -d '\r' | grep -o -E '[0-9]+x[0-9]+' | tail -n 1)
W=${SIZE%x*} ; H=${SIZE#*x}
ICON_FOUND=""
for mode in light dark; do
  if [ "$mode" = dark ]; then adb shell cmd uimode night yes; else adb shell cmd uimode night no; fi
  sleep 3
  adb shell input keyevent KEYCODE_HOME ; sleep 2
  adb exec-out screencap -p > "$OUT/b108/screenshot-b108-home-$mode.png"
  # adb install does not put an icon on the home screen; the app drawer (swipe up) lists every app.
  adb shell input swipe $((W / 2)) $((H * 4 / 5)) $((W / 2)) $((H / 5)) 300 ; sleep 3
  adb exec-out screencap -p > "$OUT/b108/screenshot-b108-drawer-$mode.png"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  B=$(adb shell cat /sdcard/ui.xml | grep -o -E '(text|content-desc)="Promptly"[^>]*bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | head -n 1 | grep -o -E '[0-9]+' | tail -n 4 | tr '\n' ' ')
  if [ -n "$B" ]; then
    ICON_FOUND="$ICON_FOUND $mode"
    # shellcheck disable=SC2086
    set -- $B
    # Crop around the drawer cell (icon and label), with a margin, at 3x for a readable preview.
    if [ -n "$CONVERT" ]; then
      X=$(( $1 > 24 ? $1 - 24 : 0 )) ; Y=$(( $2 > 24 ? $2 - 24 : 0 ))
      "$CONVERT" "$OUT/b108/screenshot-b108-drawer-$mode.png" -crop "$(( $3 - $1 + 48 ))x$(( $4 - $2 + 48 ))+$X+$Y" +repage -resize 300% "$OUT/b108/screenshot-b108-icon-$mode.png"
    fi
  fi
  adb shell input keyevent KEYCODE_HOME
done
adb shell cmd uimode night no ; sleep 2
case "$ICON_FOUND" in
  *light*dark*) result "B108 launcher icon" "PASS (\"Promptly\" found in the app drawer, light and dark; review the b108 screenshots)" ;;
  *) result "B108 launcher icon" "INCONCLUSIVE (\"Promptly\" found in the app drawer in:${ICON_FOUND:- neither mode}; review the b108 screenshots)" ;;
esac

# --- B51: camera and microphone refused ---
echo "--- B51: camera and microphone refused (gating)"
if flow b51-camera .maestro/extra/permission-denied-camera.yaml; then result "B51 camera/mic refused" "PASS"
else result "B51 camera/mic refused" "FAIL"; fi
adb shell dumpsys package "$APP" | grep -E 'android.permission.(CAMERA|RECORD_AUDIO): granted' | sed 's/^ */  /'

# --- B51: save to Photos without a media-library permission ---
echo "--- B51: save to Photos with no media-library permission (gating)"
# app.json blocks READ_MEDIA_*, so the APK should declare none: `pm revoke` says so for each.
for p in READ_MEDIA_VIDEO READ_MEDIA_IMAGES READ_MEDIA_VISUAL_USER_SELECTED READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE; do
  echo "  pm revoke $p: $(adb shell pm revoke "$APP" "android.permission.$p" 2>&1 | head -n 1 | tr -d '\r' | cut -c1-160)"
done
echo "  media permissions in the package: $(adb shell dumpsys package "$APP" | grep -c -E 'READ_MEDIA|EXTERNAL_STORAGE')"
START=$(logcat_lines)
if flow b51-media .maestro/extra/media-permission-save.yaml; then MEDIA_FLOW=PASS; else MEDIA_FLOW=FAIL; fi
sleep 2
MEDIA_CRASH=$(crashes_since "$START")
echo "  videos in MediaStore owned by this app: $(adb shell content query --uri content://media/external/video/media --projection owner_package_name 2>/dev/null | grep -c "owner_package_name=$APP")"
if [ "$MEDIA_FLOW" = PASS ] && [ "${MEDIA_CRASH:-0}" -eq 0 ]; then result "B51 save without media permission" "PASS (saved to Photos, no crash)"
else result "B51 save without media permission" "FAIL (flow $MEDIA_FLOW, $MEDIA_CRASH crash line(s) naming the app)"; fi

# --- B53: backup round-trip with bmgr ---
echo "--- B53: backup round-trip (bmgr, local transport; gating)"
mkdir -p "$OUT/b53"
if flow b53-before .maestro/extra/backup-before.yaml; then
  # Close the app without force-stop: Android skips packages in the stopped state when it picks what
  # to back up ("Backup is not allowed" on run 49360909000), whatever allowBackup says. HOME then
  # `am kill` ends the process so the database is closed, and leaves the package not stopped.
  adb shell input keyevent KEYCODE_HOME
  sleep 1
  adb shell am kill "$APP"
  adb shell bmgr enable true
  adb shell bmgr activate true >/dev/null 2>&1
  echo "  transports:"; adb shell bmgr list transports | sed 's/^/    /'
  adb shell bmgr transport com.android.localtransport/.LocalTransport
  # Lets the local transport take apps whose backup rules ask for client-side encryption (none here).
  adb shell settings put secure backup_local_transport_parameters fake_encryption_flag=true
  # Auto Backup never includes the cache dir: a file there must not come back with the restore.
  OWNER=$(adb shell stat -c %u:%g "$DATA" | tr -d '\r')
  adb shell "echo b53 > $DATA/cache/b53-excluded-probe.txt && chown $OWNER $DATA/cache/b53-excluded-probe.txt"
  echo "  app data before the backup:"; adb shell "du -sk $DATA/files $DATA/databases $DATA/cache 2>/dev/null" | sed 's/^/    /'
  adb shell bmgr backupnow "$APP" 2>&1 | tr -d '\r' | tee "$OUT/b53/backupnow.txt" | sed 's/^/  /'
  adb shell pm clear "$APP"
  echo "  restore sets:"; adb shell bmgr list sets 2>&1 | tr -d '\r' | tee "$OUT/b53/sets.txt" | sed 's/^/    /'
  TOKEN=$(awk -F: '/:/ { gsub(/ /, "", $1); print $1; exit }' "$OUT/b53/sets.txt")
  adb shell bmgr restore "${TOKEN:-1}" "$APP" 2>&1 | tr -d '\r' | tee "$OUT/b53/restore.txt" | sed 's/^/  /'
  sleep 5
  if adb shell ls "$DATA/cache/b53-excluded-probe.txt" >/dev/null 2>&1; then PROBE="the cache probe came back (cache should be excluded)"; else PROBE=""; fi
  echo "  app data after the restore:"; adb shell "du -sk $DATA/files $DATA/databases $DATA/cache 2>/dev/null" | sed 's/^/    /'
  # Judge by the app's own line: "@pm@ with result: Success" and "Backup finished" print even when
  # the app itself was refused.
  if ! grep -q -F "Package $APP with result: Success" "$OUT/b53/backupnow.txt"; then
    result "B53 backup round-trip" "FAIL (bmgr backupnow did not back up $APP: $(sed -n "s/^Package $APP with result: //p" "$OUT/b53/backupnow.txt" | head -n 1))"
  elif flow b53-after .maestro/extra/backup-after.yaml && [ -z "$PROBE" ]; then
    result "B53 backup round-trip" "PASS (script restored, cache file not restored)"
  else
    result "B53 backup round-trip" "FAIL (script or settings missing after the restore${PROBE:+, $PROBE})"
  fi
else
  result "B53 backup round-trip" "FAIL (could not create the script before the backup)"
fi

# --- B54: killed mid-recording ---
sh ../.github/scripts/host-tools.sh wait 900
echo "--- B54: app killed mid-recording (gating)"
mkdir -p "$OUT/b54"
if flow b54-start .maestro/extra/kill-recording-start.yaml; then
  PID=$(adb shell pidof "$APP" | tr -d '\r')
  echo "  recordings before the kill:"; adb shell "ls -l $DATA/files/recordings" 2>&1 | sed 's/^/    /'
  # SIGKILL, as the system's low-memory killer does: no lifecycle callback, nothing gets to finish the file.
  [ -n "$PID" ] && adb shell kill -9 "$PID"
  sleep 2
  echo "  process after the kill: $(adb shell pidof "$APP" | tr -d '\r' || true)"
  TAKE=$(newest_take)
  if [ -n "$TAKE" ] && adb pull "$TAKE" "$OUT/b54/killed-take.mp4" >/dev/null 2>&1; then
    FILE_STATE=$(probe "$OUT/b54/killed-take.mp4")
  elif [ -n "$TAKE" ]; then
    FILE_STATE="NOT PULLED (adb pull $TAKE failed)"
  else
    FILE_STATE="NO FILE (nothing in $DATA/files/recordings)"
  fi
  echo "  recovered file: $FILE_STATE"
  if flow b54-after .maestro/extra/kill-recording-after.yaml; then
    result "B54 killed mid-recording" "PASS (recovered-takes notice and take listed); file: $FILE_STATE"
  else
    result "B54 killed mid-recording" "FAIL (no recovered-takes notice or take not listed); file: $FILE_STATE"
  fi
else
  result "B54 killed mid-recording" "FAIL (could not start recording)"
fi

# --- B55: overlay absent from the recorded file ---
echo "--- B55: prompter overlay absent from the recorded file (emulator evidence only, gating)"
mkdir -p "$OUT/b55"
if flow b55 .maestro/extra/overlay-marker-record.yaml; then
  SHOT=$(find screenshots "$OUT/out-b55" -name 'extra-b55-recording.png' 2>/dev/null | head -n 1)
  TAKE=$(newest_take)
  [ -n "$TAKE" ] && adb pull "$TAKE" "$OUT/b55/take.mp4" >/dev/null 2>&1
  if [ -z "$SHOT" ] || [ ! -s "$OUT/b55/take.mp4" ]; then
    result "B55 overlay absent" "INCONCLUSIVE (screenshot: ${SHOT:-missing}; recorded file: ${TAKE:-missing})"
  else
    cp "$SHOT" "$OUT/b55/screenshot-b55-while-recording.png"
    ffmpeg -v error -y -ss 2 -i "$OUT/b55/take.mp4" -frames:v 1 "$OUT/b55/screenshot-b55-recorded-frame.png"
    python3 -I ../.github/scripts/overlay-check.py "$OUT/b55/take.mp4" "$SHOT" | tee "$OUT/b55/overlay-check.txt"
    case $(tail -n 1 "$OUT/b55/overlay-check.txt") in
      'overlay check: PASS'*) result "B55 overlay absent" "PASS (emulator evidence only; real-device check F12 still open)" ;;
      'overlay check: FAIL'*) result "B55 overlay absent" "FAIL (text found in recorded frames, compare the two b55 screenshots)" ;;
      *) result "B55 overlay absent" "INCONCLUSIVE ($(tail -n 1 "$OUT/b55/overlay-check.txt"))" ;;
    esac
  fi
else
  result "B55 overlay absent" "FAIL (the marker take was not recorded)"
fi

# --- B56: import through the real file picker ---
echo "--- B56: import through the system file picker (gating)"
adb shell mkdir -p /sdcard/Download
for f in .maestro/fixtures/b56-*; do adb push "$f" /sdcard/Download/ >/dev/null; done
# Files written over adb are normally indexed when closed; ask for a scan too, then show what is indexed.
for f in .maestro/fixtures/b56-*; do
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/${f##*/}" >/dev/null 2>&1
done
sleep 3
echo "  fixtures in MediaStore: $(adb shell content query --uri content://media/external/file --projection _display_name 2>/dev/null | grep -c '_display_name=b56-')"
for t in txt md backup; do
  if flow "b56-$t" ".maestro/extra/import-$t.yaml"; then result "B56 import $t" "PASS"
  else result "B56 import $t" "FAIL"; fi
done

# --- Report only from here on, within the time budget (see in_budget above) ---
# --- B107: dark-mode record and take screens ---
echo "--- B107: dark-mode Prepare, Record, take and export screens (for review, report only)"
if in_budget "B107 dark record/take screens"; then
  mkdir -p "$OUT/b107"
  adb shell cmd uimode night yes ; sleep 3
  if flow b107-dark .maestro/extra/dark-record-take.yaml "$(capped 600)"; then B107=PASS; else B107="FAIL (report only)"; fi
  adb shell cmd uimode night no ; sleep 2
  N=0
  for f in $(find screenshots "$OUT/out-b107-dark" -name 'extra-b107-dark-*.png' 2>/dev/null | sort -u); do
    cp "$f" "$OUT/b107/screenshot-$(basename "$f")" && N=$((N + 1))
  done
  result "B107 dark record/take screens" "$B107, $N screenshot(s) for review"
fi

# --- B87: unlabeled clickables (report only; moved here from android-e2e, which it slowed down) ---
# The step relaunches the app (launch.yaml grants every permission), so it runs after the permission checks.
# Its own 300 s budget (A11Y_BUDGET_S), or what is left of this script's, if less.
if in_budget "B87 unlabeled clickables (Home, Setup, Record, Settings)"; then
  A11Y_BUDGET_S=$(capped "${A11Y_BUDGET_S:-300}") A11Y_OUT="$OUT" sh ../.github/scripts/a11y-hierarchy-android.sh | tee "$OUT/a11y.txt"
  A11Y_TOTAL=$(sed -n 's/^unlabeled clickables in total: //p' "$OUT/a11y.txt" | tail -n 1)
  result "B87 unlabeled clickables (Home, Setup, Record, Settings)" "${A11Y_TOTAL:-no result (see the log above)}, report only"
fi

# --- VF-E2E: a Voice Follow take (report only; not in GATES) ---
# After B87, whose record screen must open in Timed mode (this flow leaves Voice Follow selected), and
# before the tours, which clear the app's data. The flow names its screenshots after what was on screen
# (see voice-follow-take.yaml); they are printed here as SHOT blocks under e2e-extra/vf (no
# "screenshot-" in the names, so the sweep at the end does not print them twice).
echo "--- VF-E2E: Voice Follow take: status pill while recording, take screen, sound in the file (report only)"
if in_budget "VF-E2E Voice Follow take"; then
  mkdir -p "$OUT/vf"
  # Only files written after this marker count as this flow's take.
  VF_MARK=/data/local/tmp/promptly-vf-e2e.mark
  # Every device call after the flow is capped too (dev_cap), so a wedged adbd cannot hold the job
  # past its limit before finish() prints the gate table.
  dev_cap() { timeout -k 5 "$(capped 60)" "$@"; }
  dev_cap adb shell "touch $VF_MARK"
  if flow vf .maestro/extra/voice-follow-take.yaml "$(capped 300)"; then VF_FLOW=PASS
  else
    case "$FLOW_RC" in 124|137) VF_FLOW="STOPPED (time budget)" ;; *) VF_FLOW=FAIL ;; esac
  fi
  for f in $(find screenshots "$OUT/out-vf" -name 'extra-vf-*.png' 2>/dev/null | sort -u); do
    cp "$f" "$OUT/vf/$(basename "$f")"
  done
  VF_SHOTS=$(find "$OUT/vf" -name 'extra-vf-*.png' 2>/dev/null | sed 's|.*/||; s/\.png$//' | sort | tr '\n' ' ')
  echo "  flow: $VF_FLOW; screenshots: ${VF_SHOTS:-none}"
  echo "  recordings dir after the take:"; dev_cap adb shell "ls -l $DATA/files/recordings" 2>&1 | sed 's/^/    /'
  # The muxed take is <name>_av.mp4; without audio the video-only file stays (with any _audio_N.wav).
  # The flow cleared the app's data and records one take, so this lists one or two files at most.
  dev_cap adb shell "find $DATA/files/recordings -name '*.mp4' -newer $VF_MARK" 2>/dev/null | tr -d '\r' | grep . > "$OUT/vf/new-takes.txt"
  VF_TAKE=$(grep '_av\.mp4$' "$OUT/vf/new-takes.txt" | head -n 1)
  [ -n "$VF_TAKE" ] || VF_TAKE=$(head -n 1 "$OUT/vf/new-takes.txt")
  # The app's diagnostics log (codes only, mirrored to SQLite kv) and the take's row: the recognizer's
  # error code, mux codes such as no_audio_segments, and audio_missing.
  rm -f "$OUT/vf/promptly.db" "$OUT/vf/promptly.db-wal" "$OUT/vf/promptly.db-shm"
  for x in "" -wal -shm; do dev_cap adb pull "$DATA/files/SQLite/promptly.db$x" "$OUT/vf/promptly.db$x" >/dev/null 2>&1; done
  python3 -I - "$OUT/vf/promptly.db" > "$OUT/vf/diagnostics.txt" 2>&1 <<'PY'
import json, sqlite3, sys
try:
    db = sqlite3.connect(sys.argv[1])
    row = db.execute("SELECT value FROM kv WHERE key = 'diagnostics.log.v1'").fetchone()
    entries = json.loads(row[0]) if row else []
    codes = [f"{e.get('source')} {e.get('code')}" for e in entries if e.get('source') in ('speech', 'mux', 'recording')]
    print("diagnostics: " + (", ".join(codes) if codes else "none"))
    speech = [str(e.get('code')) for e in entries if e.get('source') == 'speech']
    print("speech errors: " + (" ".join(speech) if speech else "none"))
    take = db.execute("SELECT file_name, audio_missing, duration_ms FROM recordings ORDER BY created_at DESC LIMIT 1").fetchone()
    print("take row: " + (f"{take[0]} audio_missing={take[1]} duration_ms={take[2]}" if take else "none"))
except Exception as e:
    print(f"diagnostics: not read ({type(e).__name__})")
PY
  sed 's/^/  /' "$OUT/vf/diagnostics.txt"
  VF_DIAG=$(sed -n 's/^diagnostics: //p' "$OUT/vf/diagnostics.txt" | head -n 1)
  # A recognizer error was seen: the audio-stopped notice on screen, or a speech code in the log.
  VF_ERR=""
  case "$VF_SHOTS" in *audio-stopped*) VF_ERR="audio-stopped notice on screen" ;; esac
  VF_SPEECH=$(sed -n 's/^speech errors: //p' "$OUT/vf/diagnostics.txt" | head -n 1)
  case "$VF_SPEECH" in ''|none) ;; *) VF_ERR="${VF_ERR:+$VF_ERR, }recognizer error $VF_SPEECH" ;; esac
  case "$VF_SHOTS" in *recording-pill*) VF_PILL="status pill shown" ;; *recording-no-pill*) VF_PILL="no status pill within 5 s of the timer" ;; *) VF_PILL="pill not reached" ;; esac
  VF_AUDIO="" ; VF_FILE=""
  if [ -n "$VF_TAKE" ]; then
    sh ../.github/scripts/host-tools.sh wait "$(capped 120)"
    if dev_cap adb pull "$VF_TAKE" "$OUT/vf/take.mp4" >/dev/null 2>&1; then
      VF_FILE=$(probe "$OUT/vf/take.mp4")
      grep -q 'codec_type=audio' "$OUT/vf/take.mp4.probe.txt" 2>/dev/null && VF_AUDIO=yes
    else
      VF_FILE="NOT PULLED (adb pull failed)"
    fi
    echo "  take ${VF_TAKE##*/}: $VF_FILE"
  fi
  VF_NOTE="flow $VF_FLOW, $VF_PILL, diagnostics: ${VF_DIAG:-not read}; emulator, no speech, no claim about recognition"
  if [ "$VF_FLOW" = "STOPPED (time budget)" ]; then
    # Cut by the budget, the app may still be recording: whatever file is there says nothing about finalize.
    result "VF-E2E Voice Follow take" "INCONCLUSIVE (the flow was stopped by the time budget; take: ${VF_TAKE:+${VF_TAKE##*/} }${VF_FILE:-none}; $VF_NOTE)"
  elif [ -z "$VF_TAKE" ]; then
    case "$VF_SHOTS" in
      *no-mode-voice*) result "VF-E2E Voice Follow take" "INCONCLUSIVE (Setup offered no Voice Follow on this emulator; $VF_NOTE)" ;;
      *paywall*) result "VF-E2E Voice Follow take" "INCONCLUSIVE (choosing Voice Follow opened the paywall; $VF_NOTE)" ;;
      *) result "VF-E2E Voice Follow take" "FAIL (no take saved; $VF_NOTE)" ;;
    esac
  else
    case "$VF_FILE" in
      PLAYABLE*)
        if [ -n "$VF_AUDIO" ] && [ "$VF_FLOW" = PASS ]; then
          result "VF-E2E Voice Follow take" "PASS (saved with an audio stream: ${VF_TAKE##*/}${VF_ERR:+, after $VF_ERR, so the sound may stop before the end}; $VF_NOTE)"
        elif [ -n "$VF_AUDIO" ]; then
          result "VF-E2E Voice Follow take" "INCONCLUSIVE (saved with an audio stream: ${VF_TAKE##*/}, but the flow failed; $VF_NOTE)"
        elif [ -n "$VF_ERR" ]; then
          result "VF-E2E Voice Follow take" "INCONCLUSIVE (saved without sound after a recognizer error ($VF_ERR): ${VF_TAKE##*/}; the job's emulator has -noaudio; $VF_NOTE)"
        else
          result "VF-E2E Voice Follow take" "FAIL (saved without sound and no recognizer error seen: ${VF_TAKE##*/}; $VF_NOTE)"
        fi ;;
      "NOT CHECKED"*) result "VF-E2E Voice Follow take" "INCONCLUSIVE (take ${VF_TAKE##*/}: $VF_FILE; $VF_NOTE)" ;;
      *) result "VF-E2E Voice Follow take" "FAIL (take ${VF_TAKE##*/}: $VF_FILE; $VF_NOTE)" ;;
    esac
  fi
  sh ../.github/scripts/print-failure-shots.sh "$OUT/vf" 'extra-vf-*.png'
fi

# --- N9: dark and large-text tours (08) and cold start, moved here from android-e2e (report only) ---
# The tours clear the app's data (08-tour.yaml), so they run after every check above. dark-android.sh
# resets night mode and the font scale when it ends; reset again here in case the budget cut it off.
if in_budget "Tours 08 (dark, font scale 1.3 and 2.0)"; then
  timeout -k 20 "$(capped 1200)" sh ../.github/scripts/dark-android.sh "$OUT" \
    || echo "::warning::android-e2e-extra: the tours were stopped by the time budget (report only)"
  adb shell cmd uimode night no ; adb shell settings put system font_scale 1.0
  TOURS=""
  for t in dark bigfont font2x; do
    TOURS="$TOURS, $t $(find "$OUT/$t" -name '*.png' ! -name '*failure*' 2>/dev/null | grep -c .)"
  done
  result "Tours 08 (dark, font scale 1.3 and 2.0)" "${TOURS#, } screenshot(s), report only"
fi
if in_budget "Cold start (am start -W, median of 5)"; then
  timeout -k 20 "$(capped 300)" sh ../.github/scripts/startup-android.sh | tee "$OUT/startup.txt"
  COLD=$(sed -n 's/^cold start median: //p' "$OUT/startup.txt" | tail -n 1)
  result "Cold start (am start -W, median of 5)" "${COLD:-no result (see the log above)}, report only"
fi

# --- Diagnostics (always) ---
echo "--- crash lines naming $APP during these checks (reported)"
grep -E "$CRASH" "$OUT/logcat.txt" 2>/dev/null | grep -E "$OURS" | tail -n 60
for name in $FAILED_LOGS; do
  echo "--- logcat during failed flow $name (app start, JS, ANR; last 120 matching lines)"
  cat "$OUT/logcat-$name.txt" 2>/dev/null
done
sh ../.github/scripts/print-failure-shots.sh "$OUT"
# Maestro details for the failed flows only (word splitting intended: a list of dirs without spaces).
# shellcheck disable=SC2086
[ -n "$FAILED_DIRS" ] && sh ../.github/scripts/print-e2e-diagnostics.sh $FAILED_DIRS
finish
