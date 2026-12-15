#!/bin/sh
# Extra Android e2e checks on the emulator (ci job android-e2e-extra). NEW, NON-GATING: none of these
# has run on CI yet. Every check prints a result line, collected in e2e-extra/results.txt and the job
# summary, and the script always exits 0. Promote a check into android-e2e.sh (as a gate, see B45 in
# docs/plans/2026-12-13-e2e-gating-tally.md) only after 5 consecutive CI runs where it passed.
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
# Run from promptly/ by reactivecircus/android-emulator-runner (emulator booted, test APK in ../apk).
# Needs ffmpeg/ffprobe on the host (installed in the background by the job; see host-tools.sh). The
# emulator image allows `adb root`, which is used to kill the app process and to read its files; it
# runs first, because it restarts adbd.
# No `set -e`: every check and diagnostic runs whatever failed before it.

APP=app.promptly.placeholder
DATA=/data/data/$APP
OUT=e2e-extra
RESULTS=$OUT/results.txt
APP_RE=$(printf '%s' "$APP" | sed 's/\./\\./g')
# Crash lines that name our app (same patterns as the B46 check in android-e2e.sh).
CRASH="FATAL EXCEPTION|E/AndroidRuntime|Fatal signal|F/DEBUG|Process $APP_RE .* has died"
OURS="(Cmdline|Process): $APP_RE([^A-Za-z0-9._]|\$)|Process $APP_RE .* has died"
mkdir -p "$OUT"
: > "$RESULTS"

result() { echo "$1: $2" | tee -a "$RESULTS"; }
# Maestro flow with its own output dirs; on failure a screenshot named for print-failure-shots.sh.
flow() {
  name=$1 ; file=$2
  if maestro test "$file" --test-output-dir "$OUT/out-$name" --debug-output "$OUT/debug-$name"; then return 0; fi
  adb exec-out screencap -p > "$OUT/screenshot-$name-failure.png"
  FAILED_DIRS="$FAILED_DIRS $OUT/debug-$name $OUT/out-$name"
  return 1
}
FAILED_DIRS=""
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

# --- Setup ---
adb root >/dev/null 2>&1 ; sleep 3 ; adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 3; done
if ! adb install -r ../apk/*.apk; then
  result "setup" "FAIL (the test APK did not install; nothing below ran)"
  echo "::warning::android-e2e-extra: the test APK did not install (non-gating)"
  exit 0
fi
adb shell settings put global hide_error_dialogs 1 ; sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
adb shell input keyevent KEYCODE_HOME
adb logcat -c
(adb logcat -v time > "$OUT/logcat.txt" &)

# --- B108: app icon in the launcher, light and dark ---
echo "--- B108: app icon in the launcher (light and dark; for review, non-gating)"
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
echo "--- B51: camera and microphone refused (non-gating)"
if flow b51-camera .maestro/extra/permission-denied-camera.yaml; then result "B51 camera/mic refused" "PASS"
else result "B51 camera/mic refused" "FAIL (non-gating)"; fi
adb shell dumpsys package "$APP" | grep -E 'android.permission.(CAMERA|RECORD_AUDIO): granted' | sed 's/^ */  /'

# --- B51: save to Photos without a media-library permission ---
echo "--- B51: save to Photos with no media-library permission (non-gating)"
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
if [ "$MEDIA_FLOW" = PASS ] && [ "${MEDIA_CRASH:-0}" -eq 0 ]; then result "B51 save without media permission" "PASS (status shown, no crash)"
else result "B51 save without media permission" "FAIL (non-gating; flow $MEDIA_FLOW, $MEDIA_CRASH crash line(s) naming the app)"; fi

# --- B53: backup round-trip with bmgr ---
echo "--- B53: backup round-trip (bmgr, local transport; non-gating)"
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
    result "B53 backup round-trip" "FAIL (non-gating; bmgr backupnow did not back up $APP: $(sed -n "s/^Package $APP with result: //p" "$OUT/b53/backupnow.txt" | head -n 1))"
  elif flow b53-after .maestro/extra/backup-after.yaml && [ -z "$PROBE" ]; then
    result "B53 backup round-trip" "PASS (script restored, cache file not restored)"
  else
    result "B53 backup round-trip" "FAIL (non-gating; script or settings missing after the restore${PROBE:+, $PROBE})"
  fi
else
  result "B53 backup round-trip" "FAIL (non-gating; could not create the script before the backup)"
fi

# --- B54: killed mid-recording ---
sh ../.github/scripts/host-tools.sh wait 900
echo "--- B54: app killed mid-recording (non-gating)"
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
    result "B54 killed mid-recording" "FAIL (non-gating; no recovered-takes notice or take not listed); file: $FILE_STATE"
  fi
else
  result "B54 killed mid-recording" "FAIL (non-gating; could not start recording)"
fi

# --- B55: overlay absent from the recorded file ---
echo "--- B55: prompter overlay absent from the recorded file (emulator evidence only, non-gating)"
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
      'overlay check: FAIL'*) result "B55 overlay absent" "FAIL (non-gating; text found in recorded frames, compare the two b55 screenshots)" ;;
      *) result "B55 overlay absent" "INCONCLUSIVE ($(tail -n 1 "$OUT/b55/overlay-check.txt"))" ;;
    esac
  fi
else
  result "B55 overlay absent" "FAIL (non-gating; the marker take was not recorded)"
fi

# --- B56: import through the real file picker ---
echo "--- B56: import through the system file picker (non-gating)"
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
  else result "B56 import $t" "FAIL (non-gating)"; fi
done

# --- B107: dark-mode record and take screens ---
echo "--- B107: dark-mode Prepare, Record, take and export screens (for review, non-gating)"
mkdir -p "$OUT/b107"
adb shell cmd uimode night yes ; sleep 3
if flow b107-dark .maestro/extra/dark-record-take.yaml; then B107=PASS; else B107="FAIL (non-gating)"; fi
adb shell cmd uimode night no ; sleep 2
N=0
for f in $(find screenshots "$OUT/out-b107-dark" -name 'extra-b107-dark-*.png' 2>/dev/null | sort -u); do
  cp "$f" "$OUT/b107/screenshot-$(basename "$f")" && N=$((N + 1))
done
result "B107 dark record/take screens" "$B107, $N screenshot(s) for review"

# --- B87: unlabeled clickables (moved here from the gating android-e2e job, which it slowed down) ---
# The step relaunches the app (launch.yaml grants every permission), so it runs after the permission checks.
A11Y_OUT="$OUT" sh ../.github/scripts/a11y-hierarchy-android.sh | tee "$OUT/a11y.txt"
A11Y_TOTAL=$(sed -n 's/^unlabeled clickables in total: //p' "$OUT/a11y.txt" | tail -n 1)
result "B87 unlabeled clickables (Home, Setup, Record, Settings)" "${A11Y_TOTAL:-no result (see the log above)}, report only"

# --- Diagnostics (always) ---
echo "--- crash lines naming $APP during these checks (reported)"
grep -E "$CRASH" "$OUT/logcat.txt" 2>/dev/null | grep -E "$OURS" | tail -n 60
sh ../.github/scripts/print-failure-shots.sh "$OUT"
# Maestro details for the failed flows only (word splitting intended: a list of dirs without spaces).
# shellcheck disable=SC2086
[ -n "$FAILED_DIRS" ] && sh ../.github/scripts/print-e2e-diagnostics.sh $FAILED_DIRS
echo "--- results (non-gating)"
cat "$RESULTS"
if [ -n "$GITHUB_STEP_SUMMARY" ]; then
  { echo "### Extra Android e2e checks (new, non-gating)"; echo; sed 's/^/- /' "$RESULTS"; } >> "$GITHUB_STEP_SUMMARY"
fi
grep -q -E ': (FAIL|INCONCLUSIVE)' "$RESULTS" && echo "::warning::android-e2e-extra: some new checks did not pass (non-gating, see results)"
exit 0
