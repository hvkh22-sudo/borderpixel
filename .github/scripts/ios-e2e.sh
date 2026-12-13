#!/bin/bash
# iOS e2e on the Simulator (ci job ios-e2e). Run from promptly/ with the simulator app unpacked at
# ios/build/Build/Products/Release-iphonesimulator/Promptly.app:  bash ../.github/scripts/ios-e2e.sh
#
# Exit status: the core flows' result first. Setup problems (Maestro install, no iPhone simulator,
# app not installable) fail at once. When the core flows passed, the groups promoted in B45 decide:
# the Hebrew core flows 01, 10 and 15 and the media self-test flow's exit (flow 16). They write
# e2e-ios/gates/<name> (0 = pass); a missing file counts as a failure. Every other group is
# non-gating and says so in the log. Evidence and run IDs: docs/plans/2026-12-13-e2e-gating-tally.md.
#
# Why a script (B44): promptly-ci.yml sets no shell, so Actions ran the inline step with `bash -e {0}`
# (no pipefail): a failing optional command (simctl ui appearance, defaults write, the reboot chain,
# bootstatus) ended the step before the failure screenshots, crash reports and `exit $CODE`. Here
# errexit and pipefail are off (also if someone later sets `shell: bash`, which adds -o pipefail):
# every required step checks its own status, optional steps are `|| true` or report a warning.
set +e
set +o pipefail
GATES="selftest-flow16 hebrew-01-first-run hebrew-10-ai-hidden hebrew-15-settings-persist"
rm -rf e2e-ios/gates

APP=ios/build/Build/Products/Release-iphonesimulator/Promptly.app
BUNDLE=app.promptly.placeholder

# --- Setup (required) ---
# Maestro pinned (security review: installer used to fetch the latest release); bump on purpose.
curl -fsSL https://get.maestro.mobile.dev | MAESTRO_VERSION=2.13.0 bash
"$HOME/.maestro/bin/maestro" --version 2>/dev/null | grep -qF 2.13.0 || { echo "::error::Maestro is not 2.13.0"; exit 1; }
export PATH="$HOME/.maestro/bin:$PATH"
UDID=$(xcrun simctl list devices available -j | python3 -c "import json,sys;d=json.load(sys.stdin)['devices'];print(next(x['udid'] for k,v in sorted(d.items(),reverse=True) if 'iOS' in k for x in v if x['name'].startswith('iPhone')))")
[ -n "$UDID" ] || { echo "::error::no available iPhone simulator on this runner"; exit 1; }
xcrun simctl boot "$UDID" || echo "simctl boot $UDID exited non-zero (already booted?)"
xcrun simctl bootstatus "$UDID" -b || echo "::warning::simctl bootstatus failed for $UDID"
xcrun simctl install "$UDID" "$APP" || { echo "::error::could not install Promptly.app on the iPhone simulator"; exit 1; }
mkdir -p e2e-ios
xcrun simctl launch "$UDID" "$BUNDLE" ; sleep 20
echo "--- smoke: app process" ; xcrun simctl spawn "$UDID" launchctl list | grep -i promptly || echo "NOT RUNNING"
xcrun simctl io "$UDID" screenshot e2e-ios/launch.png || true

# --- Core flows (gating) ---
# The XCTest driver sometimes needs more than Maestro's default to come up on a cold simulator.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
# The app's own log is read from here at the end (the whole run, not only its last minutes).
LOG_START=$(date '+%Y-%m-%d %H:%M:%S')
maestro --device "$UDID" test .maestro/ --exclude-tags camera,hebrew,tour,store,ios-flaky,selftest,new --test-output-dir e2e-ios/out --debug-output e2e-ios/debug 2>&1 | tee e2e-ios/core.log
CODE=${PIPESTATUS[0]}
# One retry, only when the driver never started: an app failure is not retried.
if [ "$CODE" != 0 ] && grep -q "driver not ready in time" e2e-ios/core.log; then
  echo "Core flows: driver did not start, retrying once"
  CODE=0 ; maestro --device "$UDID" test .maestro/ --exclude-tags camera,hebrew,tour,store,ios-flaky,selftest,new --test-output-dir e2e-ios/out --debug-output e2e-ios/debug || CODE=$?
fi
echo "core flows exit: $CODE"
# Keep whatever Maestro wrote to its default location for the core flows before the tours add more.
if [ -d ~/.maestro/tests ]; then cp -R ~/.maestro/tests e2e-ios/maestro-home || true; fi

# --- Everything below is non-gating, except the B45 gates (flow 16's exit, Hebrew 01/10/15) ---
sh ../.github/scripts/selftest-ios.sh "$UDID"
# Flow 14 (stale deep links) is tagged ios-flaky: the system 'Open in app?' dialog failed it
# 3 runs of 4 on 2026-12-02. Run it here, non-gating and once (no retry), with a screenshot
# and the UI tree on failure, to learn why before it gates on iOS again.
echo "--- Deep links (14, non-gating on iOS)"
mkdir -p e2e-ios/deeplinks
if maestro --device "$UDID" test .maestro/14-deep-links.yaml --test-output-dir e2e-ios/out-deeplinks --debug-output e2e-ios/debug-deeplinks; then
  echo "flow 14 on iOS: PASS"
else
  echo "flow 14 on iOS: FAIL (non-gating)"
  xcrun simctl io "$UDID" screenshot e2e-ios/deeplinks/screenshot-14-failure.png || true
  find e2e-ios/debug-deeplinks -name '*.json' -path '*hierarchy*' 2>/dev/null | head -n 1 | xargs -I{} sh -c 'echo "--- UI tree at failure"; head -c 4000 "{}"; echo'
fi
echo "--- New flows (tag new, non-gating)"
if grep -qx '  - new' .maestro/*.yaml; then maestro --device "$UDID" test .maestro/ --include-tags new --test-output-dir e2e-ios/out-new && echo "new flows on iOS: PASS" || echo "new flows on iOS: FAIL (non-gating)"; else echo "no flows tagged new"; fi

echo "--- Dark mode tour (08)"
xcrun simctl ui "$UDID" appearance dark || echo "::warning::could not switch the simulator to dark mode"
mkdir -p e2e-ios/dark
maestro --device "$UDID" test -e SHOT=dark .maestro/08-tour.yaml --test-output-dir e2e-ios/out-dark || echo "Dark tour failed (non-gating)"
find e2e-ios/out-dark screenshots -name '08-dark-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/dark/screenshot-$(basename "$f")"; done
xcrun simctl ui "$UDID" appearance light || echo "::warning::could not switch the simulator back to light mode"

echo "--- Large text tour (08, accessibility-extra-large)"
xcrun simctl ui "$UDID" content_size accessibility-extra-large || echo "::warning::could not set the large text size"
mkdir -p e2e-ios/bigfont
maestro --device "$UDID" test -e SHOT=bigfont .maestro/08-tour.yaml --test-output-dir e2e-ios/out-bigfont || echo "Large text tour failed (non-gating)"
find e2e-ios/out-bigfont screenshots -name '08-bigfont-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/bigfont/screenshot-$(basename "$f")"; done
xcrun simctl ui "$UDID" content_size large || echo "::warning::could not reset the text size"

echo "--- Hebrew / RTL (07)"
xcrun simctl spawn "$UDID" defaults write NSGlobalDomain AppleLanguages -array he en || echo "::warning::could not set AppleLanguages"
xcrun simctl spawn "$UDID" defaults write NSGlobalDomain AppleLocale he_IL || echo "::warning::could not set AppleLocale"
{ xcrun simctl shutdown "$UDID" && xcrun simctl boot "$UDID" && xcrun simctl bootstatus "$UDID" -b >/dev/null; } \
  || echo "::warning::simulator reboot for Hebrew did not complete; the Hebrew flows below may fail"
# After a reboot the XCTest driver can take longer than Maestro's default to come up.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
sleep 30
mkdir -p e2e-ios/he
xcrun simctl spawn "$UDID" defaults read NSGlobalDomain AppleLanguages || true
# One retry: the driver start-up after the reboot still times out now and then.
maestro --device "$UDID" test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e-ios/out-he \
  || { echo "Hebrew flow: retrying once"; maestro --device "$UDID" test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e-ios/out-he; } \
  || { echo "Hebrew flow failed (non-gating)"; xcrun simctl io "$UDID" screenshot e2e-ios/he/screenshot-he-failure.png || true; }
find e2e-ios/out-he screenshots -name '07-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/he/screenshot-$(basename "$f")"; done
# Core flows that select only by testID, again with the system in Hebrew (RTL layout, Hebrew
# strings). No retry, so a failure shows. 01, 10 and 15 gate (B45); 06 stays reported only until its
# B48 steps have passed on CI.
echo "--- Core flows in Hebrew (01, 10, 15 gating; 06 non-gating)"
mkdir -p e2e-ios/gates
for f in 01-first-run 06-paywall 10-ai-hidden 15-settings-persist; do
  case $f in 06-paywall) KIND=non-gating ;; *) KIND=gating ;; esac
  if maestro --device "$UDID" test ".maestro/$f.yaml" --test-output-dir e2e-ios/out-he-core; then RC=0; echo "Hebrew $f on iOS: PASS"
  else RC=1; echo "Hebrew $f on iOS: FAIL ($KIND)"; xcrun simctl io "$UDID" screenshot "e2e-ios/he/screenshot-he-$f-failure.png" || true; fi
  if [ "$KIND" = gating ]; then echo "$RC" > "e2e-ios/gates/hebrew-$f"; fi
done

# --- Diagnostics (always printed, whatever failed above) ---
sh ../.github/scripts/print-failure-shots.sh e2e-ios
sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/debug e2e-ios/out e2e-ios/maestro-home
echo "--- iOS crash reports for Promptly (simulator)"
# Newest first by time; the report names (Promptly-<date>.ips) contain no spaces.
# shellcheck disable=SC2012
for f in $(ls -t ~/Library/Logs/DiagnosticReports/Promptly* 2>/dev/null | head -n 3); do echo "=== $f"; head -c 6000 "$f"; echo; done
xcrun simctl spawn "$UDID" log show --start "$LOG_START" --predicate 'process == "Promptly"' --style compact 2>/dev/null | grep -i -E 'error|fault|exception|crash' | tail -n 80 || true

# --- iPad (non-gating) ---
# iPad layout: the tour on an iPad simulator, screenshots only.
echo "--- iPad tour (08, non-gating)"
IPAD=$(xcrun simctl list devices available -j | python3 -c "import json,sys;d=json.load(sys.stdin)['devices'];print(next((x['udid'] for k,v in sorted(d.items(),reverse=True) if 'iOS' in k for x in v if x['name'].startswith('iPad')),''))")
if [ -n "$IPAD" ]; then
  xcrun simctl shutdown "$UDID" || true
  xcrun simctl boot "$IPAD" || echo "simctl boot $IPAD exited non-zero (already booted?)"
  xcrun simctl bootstatus "$IPAD" -b >/dev/null || echo "::warning::simctl bootstatus failed for the iPad simulator"
  xcrun simctl install "$IPAD" "$APP" || echo "::warning::could not install Promptly.app on the iPad simulator"
  xcrun simctl launch "$IPAD" "$BUNDLE" ; sleep 20
  mkdir -p e2e-ios/ipad
  if maestro --device "$IPAD" test -e SHOT=ipad .maestro/08-tour.yaml --test-output-dir e2e-ios/out-ipad; then echo "iPad tour: PASS"
  else echo "iPad tour: FAIL (non-gating)"; xcrun simctl io "$IPAD" screenshot e2e-ios/ipad/screenshot-ipad-failure.png || true; fi
  find e2e-ios/out-ipad screenshots -name '08-ipad-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/ipad/screenshot-$(basename "$f")"; done

  # B49: store path, record entry without a camera and paywall (flow 20), portrait then landscape.
  # NON-GATING: this flow has never run on CI. Its result is printed per orientation and written to
  # e2e-ios/ipad/flow20-results.txt, but not folded into the exit status. Promote it (fold IPAD_CODE
  # into the exit, and make "no iPad simulator" an error instead of a skip) only after 5 consecutive
  # CI runs with both orientations PASS, run IDs recorded in QUALITY_CHECKLIST.md, and the 20-*.png
  # screenshots reviewed for a usable layout in both orientations.
  echo "--- iPad flow 20 (store path, record entry, paywall; portrait and landscape; non-gating)"
  IPAD_CODE=0
  for o in portrait:PORTRAIT landscape:LANDSCAPE_LEFT; do
    name=${o%%:*} ; orient=${o#*:}
    if maestro --device "$IPAD" test -e ORIENT="$orient" -e SHOT="ipad-$name" .maestro/20-ipad.yaml \
         --test-output-dir "e2e-ios/ipad/out-20-$name" --debug-output "e2e-ios/ipad/debug-20-$name"; then
      echo "iPad flow 20 ($name): PASS" | tee -a e2e-ios/ipad/flow20-results.txt
    else
      IPAD_CODE=1
      echo "iPad flow 20 ($name): FAIL (non-gating)" | tee -a e2e-ios/ipad/flow20-results.txt
      xcrun simctl io "$IPAD" screenshot "e2e-ios/ipad/screenshot-20-$name-failure.png" || true
    fi
    find "e2e-ios/ipad/out-20-$name" screenshots \( -name "20-ipad-$name-*.png" -o -name "store-ipad-$name-*.png" \) 2>/dev/null \
      | while read -r f; do cp "$f" "e2e-ios/ipad/screenshot-$(basename "$f")"; done
  done
  echo "iPad flow 20 overall: $([ "$IPAD_CODE" = 0 ] && echo PASS || echo 'FAIL (non-gating)')"
  sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/ipad/debug-20-portrait e2e-ios/ipad/debug-20-landscape e2e-ios/ipad/out-20-portrait e2e-ios/ipad/out-20-landscape

  xcrun simctl shutdown "$IPAD" || true
  sh ../.github/scripts/print-failure-shots.sh e2e-ios/ipad
else
  echo "no iPad simulator on this runner: iPad tour and iPad flow 20 skipped"
fi

# --- B45: groups promoted to gating (read only when the core flows passed) ---
echo "--- promoted groups (gating since B45; 0 = pass)"
GATES_FAILED=""
for g in $GATES; do
  v=$(cat "e2e-ios/gates/$g" 2>/dev/null)
  case "$v" in
    0) echo "  $g: PASS" ;;
    '') echo "  $g: DID NOT RUN"; GATES_FAILED="$GATES_FAILED $g" ;;
    *) echo "  $g: FAIL ($v)"; GATES_FAILED="$GATES_FAILED $g" ;;
  esac
done
if [ "$CODE" = 0 ] && [ -n "$GATES_FAILED" ]; then
  echo "::error::promoted e2e group(s) failed or did not run:$GATES_FAILED (see the log sections above)"
  exit 1
fi
exit "$CODE"
