#!/bin/sh
# Upgrade path on the Android emulator (B52). GATING in promptly-ci's android-upgrade job (since
# 2026-12-20, after five green runs); report-only when dispatched through promptly-upgrade.yml.
#   1. clean-install the OLDER test APK (../apk-old) and create a script with it (upgrade/before.yaml);
#   2. `adb install -r` the NEWER test APK (../apk-new) over it, which keeps the app's data, as a
#      store update does;
#   3. check the script and its text are still there and onboarding did not come back
#      (upgrade/after.yaml). A broken migration or a renamed storage key fails here.
# Run from promptly/ by android-emulator-runner. Exit 0 only when all three steps passed; the result
# line is also written to e2e/upgrade/result.txt. No `set -e`: diagnostics run whatever failed.
APP=com.borderpixel.teleprompter
OUT=e2e/upgrade
mkdir -p "$OUT"

result() {
  echo "upgrade path: $1"
  echo "$1" > "$OUT/result.txt"
}
pkg_info() {
  adb shell dumpsys package "$APP" | grep -E 'versionCode|versionName|firstInstallTime|lastUpdateTime' | sed 's/^ */  /'
}
shots() { sh ../.github/scripts/print-failure-shots.sh "$OUT"; }

OLD_APK=$(find ../apk-old -maxdepth 1 -name '*.apk' 2>/dev/null | head -n 1)
NEW_APK=$(find ../apk-new -maxdepth 1 -name '*.apk' 2>/dev/null | head -n 1)
if [ -z "$OLD_APK" ] || [ -z "$NEW_APK" ]; then result "FAIL (an APK is missing)"; exit 1; fi
echo "older APK: $(sha256sum "$OLD_APK" | cut -c1-16)  newer APK: $(sha256sum "$NEW_APK" | cut -c1-16)"
if cmp -s "$OLD_APK" "$NEW_APK"; then result "FAIL (both APKs are the same file: nothing to upgrade)"; exit 1; fi

adb shell settings put global hide_error_dialogs 1
adb uninstall "$APP" >/dev/null 2>&1
adb logcat -c
(adb logcat -v time > "$OUT/logcat.txt" &)

echo "--- 1. install the older build and create a script"
adb install "$OLD_APK" || { result "FAIL (the older APK did not install)"; exit 1; }
pkg_info
if ! maestro test .maestro/upgrade/before.yaml --test-output-dir "$OUT/out-before"; then
  result "FAIL (could not create the script with the older build; not an upgrade failure)"
  adb exec-out screencap -p > "$OUT/screenshot-before-failure.png"; shots; exit 1
fi
adb shell am force-stop "$APP"

echo "--- 2. install the newer build over it (adb install -r keeps the app's data)"
if ! adb install -r "$NEW_APK"; then
  # INSTALL_FAILED_UPDATE_INCOMPATIBLE: the two APKs are signed with different keys.
  result "FAIL (adb install -r of the newer APK was refused; see the error above)"; exit 1
fi
pkg_info

echo "--- 3. the script must still be there"
CODE=0
maestro test .maestro/upgrade/after.yaml --test-output-dir "$OUT/out-after" || CODE=$?
adb exec-out screencap -p > "$OUT/last.png"
echo "--- crash lines naming this app during the upgrade test (0 = no crash)"
APP_RE=$(printf '%s' "$APP" | sed 's/\./\\./g')
CRASHES=$(grep -c -E "(Cmdline|Process): $APP_RE([^A-Za-z0-9._]|\$)|Process $APP_RE .* has died" "$OUT/logcat.txt")
echo "$CRASHES"
if [ "$CODE" != 0 ]; then
  result "FAIL (after the update the script or its text is missing, or onboarding came back)"
  grep -E "FATAL EXCEPTION|E/AndroidRuntime|ReactNativeJS.*(Error|error)|migrat" "$OUT/logcat.txt" | tail -n 80
  shots; exit 1
fi
if [ "$CRASHES" -gt 0 ]; then
  result "FAIL (the data survived, but the app crashed during the test)"
  grep -E "FATAL EXCEPTION|E/AndroidRuntime|Fatal signal|has died" "$OUT/logcat.txt" | tail -n 80
  exit 1
fi
result "PASS (script and settings kept across the update)"
exit 0
