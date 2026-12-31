#!/bin/bash
# iOS e2e on the Simulator (ci job ios-e2e). Run from promptly/ with the simulator app unpacked at
# ios/build/Build/Products/Release-iphonesimulator/Camfident.app:  bash ../.github/scripts/ios-e2e.sh
#
# Exit status: the core flows' result first. Setup problems (Maestro install, no iPhone simulator,
# app not installable) fail at once. When the core flows passed, the groups promoted in B45 decide:
# Hebrew flow 07 (one retry, as on Android; IOS-GATES), the Hebrew core flows 01, 06 (since 2026-12-15),
# 10 and 15 (one Maestro run, gated flow by flow from its JUnit report; N7), the media self-test (flow 16's
# exit, the app's report and, where ffmpeg is available, the host check; IOS-GATES), iPad flow 20 (both
# orientations; B49, gating since 9 runs in a row passed, acc191c to ebdd4a7) and the flows tagged `new`
# (gate new-flows, read flow by flow from the JUnit report; 06-paywall-links too since N5, 2026-12-20). They write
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
# selftest-host-check is added after the self-test unless that step says ffmpeg was missing (see there).
GATES="selftest-flow16 selftest-report new-flows hebrew-07 hebrew-01-first-run hebrew-06-paywall hebrew-10-ai-hidden hebrew-15-settings-persist ipad-flow20"
rm -rf e2e-ios/gates e2e-ios/junit

APP=ios/build/Build/Products/Release-iphonesimulator/Camfident.app
BUNDLE=com.borderpixel.teleprompter
# B65: one exact simulator model and runtime (set in promptly-ci.yml ios-e2e; these defaults match it).
IOS_SIM_RUNTIME=${IOS_SIM_RUNTIME:-iOS 26.5}
IOS_SIM_IPHONE=${IOS_SIM_IPHONE:-iPhone 17 Pro}
IOS_SIM_IPAD=${IOS_SIM_IPAD:-iPad Pro 13-inch (M5)}

# --- Setup (required) ---
# Maestro comes from ./.github/actions/setup-maestro in the workflow (B102: pinned release zip, sha256
# checked, cached; was curl | bash here). Still fail at once unless it is on PATH at the pinned version.
maestro --version 2>/dev/null | grep -qxF 2.13.0 || { echo "::error::Maestro is not 2.13.0 (run ./.github/actions/setup-maestro before this script)"; exit 1; }
UDID=$(xcrun simctl list -j | python3 ../.github/scripts/ios-sim-udid.py "$IOS_SIM_IPHONE" "$IOS_SIM_RUNTIME")
[ -n "$UDID" ] || { echo "::error::no available '$IOS_SIM_IPHONE' simulator on runtime '$IOS_SIM_RUNTIME' on this runner (available runtimes and devices above). Pick a model and runtime on purpose and update IOS_SIM_* in promptly-ci.yml."; exit 1; }
echo "iPhone simulator: $IOS_SIM_IPHONE, $IOS_SIM_RUNTIME, $UDID"
xcrun simctl boot "$UDID" || echo "simctl boot $UDID exited non-zero (already booted?)"
xcrun simctl bootstatus "$UDID" -b || echo "::warning::simctl bootstatus failed for $UDID"
xcrun simctl install "$UDID" "$APP" || { echo "::error::could not install Camfident.app on the iPhone simulator"; exit 1; }
mkdir -p e2e-ios e2e-ios/junit
xcrun simctl launch "$UDID" "$BUNDLE" ; sleep 20
echo "--- smoke: app process" ; xcrun simctl spawn "$UDID" launchctl list | grep -i -F com.borderpixel.teleprompter || echo "NOT RUNNING"
xcrun simctl io "$UDID" screenshot e2e-ios/launch.png || true

# --- Core flows (gating) ---
# The XCTest driver sometimes needs more than Maestro's default to come up on a cold simulator.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
# The app's own log is read from here at the end (the whole run, not only its last minutes).
LOG_START=$(date '+%Y-%m-%d %H:%M:%S')
# B63: --format junit writes e2e-ios/report.xml for the per-flow table in the job summary (report only).
maestro --device "$UDID" test .maestro/ --exclude-tags camera,hebrew,tour,store,ios-flaky,selftest,new --format junit --output e2e-ios/report.xml --test-output-dir e2e-ios/out --debug-output e2e-ios/debug 2>&1 | tee e2e-ios/core.log
CODE=${PIPESTATUS[0]}
# One retry, only when the driver never started: an app failure is not retried.
if [ "$CODE" != 0 ] && grep -q "driver not ready in time" e2e-ios/core.log; then
  echo "Core flows: driver did not start, retrying once"
  CODE=0 ; maestro --device "$UDID" test .maestro/ --exclude-tags camera,hebrew,tour,store,ios-flaky,selftest,new --format junit --output e2e-ios/report.retry.xml --test-output-dir e2e-ios/out --debug-output e2e-ios/debug || CODE=$?
fi
echo "core flows exit: $CODE"
# B62 follow-up: flow 14 failed once here (acc191c) with the link's alert confirmed and no screen
# shown; print what iOS and the app logged about the URL, while the window is still fresh.
[ "$CODE" = 0 ] || sh ../.github/scripts/ios-link-log.sh "$UDID" "$LOG_START"
# Keep whatever Maestro wrote to its default location for the core flows before the tours add more.
if [ -d ~/.maestro/tests ]; then cp -R ~/.maestro/tests e2e-ios/maestro-home || true; fi

# --- Everything below is non-gating, except the B45 gates (the media self-test, new flows,
# Hebrew 07 and 01/06/10/15, iPad flow 20) ---
sh ../.github/scripts/selftest-ios.sh "$UDID"
# IOS-GATES: the host check needs ffmpeg from Homebrew, which this runner does not always have. It gates
# only where it ran: selftest-ios.sh leaves the marker below (and a ::warning::) when ffmpeg was missing.
# Without the marker the gate is expected, so a missing gate file still reads DID NOT RUN and fails.
if [ -f e2e-ios/selftest/host-check-not-run ]; then
  echo "selftest-host-check: DID NOT RUN (no ffmpeg on this runner; not gated in this run)"
else
  GATES="$GATES selftest-host-check"
fi
# Flow 14 (stale deep links) is in the gating core run above since B62 (20 of 20 in promptly-ios-stress
# run 49385497274). ios-flaky stays in --exclude-tags for a flow that needs the same treatment later.
# New flows: gate new-flows since 2026-12-16. 01, 02, 12, 13 and 14-not-found passed all 12 saved
# ios-e2e runs from c795861 to 1eb68dc's re-run; the group passed 6 in a row (faf6248 to 1eb68dc's re-run).
# 06-paywall-links was non-gating on iOS until N5 (still printed, with its timings): with the open-then-close
# Safari warm-up it passed 5 of 5 (faf6248, 0586205, 9fa372a, 1eb68dc twice), but its Terms step was slow in 4 of them: the wait for Safari to cover the app took 11.4, 12.9 and 13.3 s of 15, and the
# Terms tap itself took 17.8 s on 1eb68dc. Leaving Safari running (cb3142d) passed with a 25.5 s wait. That time is
# Safari's, not the app's. N5 (2026-12-18): its two waits for Safari to cover the app are 35 s here
# (-e BROWSER_WAIT_MS=35000; about 2x the slowest measured pass, 16.9 s on 60c82d3; Android keeps the
# flow's 15 s default). It gates since 2026-12-20: both 35 s waits stayed under half (no NEAR-TIMEOUT
# line) in 6 ios-e2e runs in a row (1ac6c46, cb0c060, c05e977, ca13d89, 95796e7's re-run, 0513c41) and
# the flow passed all 6. Its 15 s wait for the app to come back (step 31, paywall-privacy) took 11.5 s
# and 8.4 s in two of them, under half in the other four: the --timings-only lines below keep showing it.
# The gate is read per flow from the JUnit report, so a missing report or
# flow (Maestro stopped early) fails it. Same step, order and state as those runs, no retry.
echo "--- New flows (tag new; gating)"
# Any flow with a `- new` list item (any indentation, quoted or with an inline # comment, as Maestro
# reads tags; junit-gate.py reads them the same way).
if grep -qE "^[[:space:]]*-[[:space:]]+[\"']?new[\"']?[[:space:]]*(#.*)?\$" .maestro/*.yaml; then
  # Safari warm-up: 06-paywall-links is the job's first flow to open Safari. With no warm-up it failed
  # 2 of 11 runs at the same wait, both at Safari's first launch: c795861 (paywall still shown after 22.3 s
  # of 15, Safari's first-run start page 0% loaded) and 6171cf5 (15.1 s of 15, then the next wait ran
  # 33.6 s with the paywall on screen). Open the app's own terms page once here and close Safari again.
  # Measured with this variant: 5 of 5 passed (faf6248, 0586205, 9fa372a, 1eb68dc twice), the Terms wait
  # under 7.5 s twice, then 11.4, 12.9 and 13.3 s of 15. Leaving Safari running instead (cb3142d, 1 run, a slow runner) took
  # 25.5 s, so it was reverted: too few runs to call either variant better, and this one has the data.
  # The warm-up stays as measured; only the two waits in the flow changed (N5: 15 s to 35 s).
  SW0=$(date +%s)
  xcrun simctl openurl "$UDID" "https://hvkh22-sudo.github.io/borderpixel/apps/promptly/terms/" \
    || echo "::warning::Safari warm-up: could not open the terms page"
  sleep 15
  xcrun simctl terminate "$UDID" com.apple.mobilesafari || echo "Safari warm-up: Safari was not running"
  echo "Safari warm-up: $(( $(date +%s) - SW0 ))s"
  # N5: BROWSER_WAIT_MS sets 06-paywall-links' two Safari waits (default 15 s, kept on Android).
  if maestro --device "$UDID" test .maestro/ --include-tags new -e BROWSER_WAIT_MS=35000 --format junit --output e2e-ios/junit/new.xml --test-output-dir e2e-ios/out-new; then
    echo "new flows on iOS: PASS"
    # Steps close to their timeout or slow taps, from the passing run (the data a timeout change needs).
    sh ../.github/scripts/print-e2e-diagnostics.sh --timings-only e2e-ios/out-new
  else
    echo "new flows on iOS: FAIL (see the per-flow gate lines below)"
    # The failing step was not printed before (14-deep-links-not-found on 52e051b: only the junit line).
    sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/out-new
  fi
  mkdir -p e2e-ios/gates
  python3 ../.github/scripts/junit-gate.py e2e-ios/junit/new.xml .maestro new
  echo "$?" > e2e-ios/gates/new-flows
else echo "no flows tagged new"; mkdir -p e2e-ios/gates; echo 0 > e2e-ios/gates/new-flows; fi

# B61: the tours get one retry, as on Android (dark-android.sh): in run 48443929958 both failed at
# launch right after `simctl ui` changed the appearance. A tour that passes only on its retry prints
# ::warning::, so the flakiness stays visible. Both tours stay non-gating. A short settle after each
# `simctl ui` change, as dark-android.sh does after its uimode / font-scale change.
run_tour() {
  shot=$1 ; label=$2
  if maestro --device "$UDID" test -e SHOT="$shot" .maestro/08-tour.yaml --format junit --output "e2e-ios/junit/tour-$shot.xml" --test-output-dir "e2e-ios/out-$shot"; then
    echo "$label: PASS"; return 0
  fi
  echo "$label: retrying once"
  if maestro --device "$UDID" test -e SHOT="$shot" .maestro/08-tour.yaml --format junit --output "e2e-ios/junit/tour-$shot.retry.xml" --test-output-dir "e2e-ios/out-$shot"; then
    echo "::warning::$label passed only on its retry (non-gating)"; return 0
  fi
  echo "$label failed (non-gating)"; return 1
}

echo "--- Dark mode tour (08)"
xcrun simctl ui "$UDID" appearance dark || echo "::warning::could not switch the simulator to dark mode"
sleep 3
mkdir -p e2e-ios/dark
run_tour dark "Dark tour"
find e2e-ios/out-dark screenshots -name '08-dark-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/dark/screenshot-$(basename "$f")"; done
xcrun simctl ui "$UDID" appearance light || echo "::warning::could not switch the simulator back to light mode"

# B86: the largest Dynamic Type size (AX5), the size Apple's large-text bar is checked at. The app caps
# its text at 1.8x (MAX_FONT_SCALE), so this shows the layouts at that cap. The size actually applied
# is printed (simctl prints the current size when given none), so a silently ignored change shows.
AX5=accessibility-extra-extra-extra-large
echo "--- Large text tour (08, AX5 $AX5)"
xcrun simctl ui "$UDID" content_size "$AX5" || echo "::warning::could not set the large text size ($AX5)"
sleep 3
NOW_SIZE=$(xcrun simctl ui "$UDID" content_size 2>/dev/null | tr -d '[:space:]')
echo "content size now: ${NOW_SIZE:-unknown}"
[ "$NOW_SIZE" = "$AX5" ] || echo "::warning::the simulator content size is '${NOW_SIZE:-unknown}', not $AX5 (the large text tour below is non-gating)"
mkdir -p e2e-ios/bigfont
run_tour bigfont "Large text tour"
find e2e-ios/out-bigfont screenshots -name '08-bigfont-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/bigfont/screenshot-$(basename "$f")"; done
xcrun simctl ui "$UDID" content_size large || echo "::warning::could not reset the text size"

# B108: the app icon on the home screen, light and dark, for human review (non-gating, no check:
# nothing here can fail the job). Terminating the app leaves SpringBoard on screen. simctl install puts
# a new app in the first free home-screen slot, which can be on a later page; then the shot shows
# page 1 only and says so to the reviewer. Printed into the log as SHOT blocks (b108-ios-home-*).
echo "--- B108: app icon on the home screen (light and dark; for review, non-gating)"
mkdir -p e2e-ios/b108
xcrun simctl terminate "$UDID" "$BUNDLE" || echo "simctl terminate exited non-zero (app not running?)"
for mode in light dark; do
  xcrun simctl ui "$UDID" appearance "$mode" || echo "::warning::could not switch the simulator to $mode mode"
  sleep 3
  xcrun simctl io "$UDID" screenshot "e2e-ios/b108/b108-ios-home-$mode.png" || echo "::warning::B108: no $mode home-screen screenshot"
done
xcrun simctl ui "$UDID" appearance light || echo "::warning::could not switch the simulator back to light mode"
sh ../.github/scripts/print-failure-shots.sh e2e-ios/b108 'b108-ios-home-*.png'
echo "B108: review the b108-ios-home-light/dark shots above (if Camfident is not on page 1, it is on a later page)"

echo "--- Hebrew / RTL (07)"
xcrun simctl spawn "$UDID" defaults write NSGlobalDomain AppleLanguages -array he en || echo "::warning::could not set AppleLanguages"
xcrun simctl spawn "$UDID" defaults write NSGlobalDomain AppleLocale he_IL || echo "::warning::could not set AppleLocale"
{ xcrun simctl shutdown "$UDID" && xcrun simctl boot "$UDID" && xcrun simctl bootstatus "$UDID" -b >/dev/null; } \
  || echo "::warning::simulator reboot for Hebrew did not complete; the Hebrew flows below may fail"
# After a reboot the XCTest driver can take longer than Maestro's default to come up.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
sleep 30
mkdir -p e2e-ios/he e2e-ios/gates
xcrun simctl spawn "$UDID" defaults read NSGlobalDomain AppleLanguages || true
# IOS-GATES: gating (gate hebrew-07), as on Android. One retry, as in hebrew-android.sh: the driver
# start-up after the reboot still times out now and then. A pass only on the retry prints ::warning::,
# so the flakiness stays visible.
if maestro --device "$UDID" test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e-ios/out-he; then H07=0
else
  echo "Hebrew flow: retrying once"
  if maestro --device "$UDID" test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e-ios/out-he; then
    H07=0; echo "::warning::Hebrew flow 07 passed only on its retry (iOS)"
  else H07=1; fi
fi
if [ "$H07" = 0 ]; then echo "Hebrew 07 on iOS: PASS"
else echo "Hebrew 07 on iOS: FAIL (gating)"; xcrun simctl io "$UDID" screenshot e2e-ios/he/screenshot-he-failure.png || true; fi
echo "$H07" > e2e-ios/gates/hebrew-07
find e2e-ios/out-he screenshots -name '07-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/he/screenshot-$(basename "$f")"; done
# Core flows that select only by testID, again with the system in Hebrew (RTL layout, Hebrew
# strings). No retry, so a failure shows. 01, 10 and 15 gate (B45), and 06 since 2026-12-15 (every
# iOS run since its B48 steps were added passed it).
# N7: one Maestro run instead of four (each run started the XCTest driver again). The four files are
# passed in this order on purpose, because state carries from one flow to the next: given only flow
# files, Maestro 2.13.0 reads no config.yaml and runs them in the order given (WorkspaceExecutionPlanner
# keeps the input order, TestSuiteInteractor runs the list in order and goes on after a failure). A tag
# run would not keep it: only 01 is a flowsOrder prefix of these four, the others would follow in
# directory order. The language set above stays for the whole run; nothing ran between the old calls.
# Each flow still has its own gate (hebrew-<flow>), read from the JUnit report through junit-gate.py
# (tag he-core lists the flows it expects): a flow missing from the report (Maestro stopped early) fails.
echo "--- Core flows in Hebrew (01, 06, 10, 15; one run; gating)"
if maestro --device "$UDID" test .maestro/01-first-run.yaml .maestro/06-paywall.yaml .maestro/10-ai-hidden.yaml .maestro/15-settings-persist.yaml \
     --format junit --output e2e-ios/junit/he-core.xml --test-output-dir e2e-ios/out-he-core; then
  echo "Hebrew core run on iOS: maestro exit 0"
else
  echo "Hebrew core run on iOS: maestro exit non-zero (see the per-flow gate lines below)"
  xcrun simctl io "$UDID" screenshot e2e-ios/he/screenshot-he-core-failure.png || true
  sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/out-he-core
fi
python3 ../.github/scripts/junit-gate.py e2e-ios/junit/he-core.xml .maestro he-core > e2e-ios/he/he-core-gate.txt
cat e2e-ios/he/he-core-gate.txt
for f in 01-first-run 06-paywall 10-ai-hidden 15-settings-persist; do
  KIND=gating
  if grep -qxF "$f: PASS (gating)" e2e-ios/he/he-core-gate.txt; then RC=0; echo "Hebrew $f on iOS: PASS"
  else RC=1; echo "Hebrew $f on iOS: FAIL ($KIND)"; fi
  if [ "$KIND" = gating ]; then echo "$RC" > "e2e-ios/gates/hebrew-$f"; fi
done

# B62: late iOS link alerts (report only). open-link*.yaml asks for a link again when iOS never showed
# its 'Open in "Camfident"?' alert, and launch.yaml cancels such an alert left over from an earlier flow;
# each leaves a marker screenshot. Counted here so neither happens unnoticed.
LINK_AGAIN=$(find e2e-ios -name 'link-rerequested*.png' 2>/dev/null | wc -l | tr -d ' ')
LATE_ALERT=$(find e2e-ios -name 'late-link-alert-cancelled*.png' 2>/dev/null | wc -l | tr -d ' ')
echo "late iOS link alerts: link asked again in $LINK_AGAIN flow(s), stray alert cancelled at $LATE_ALERT launch(es)"
if [ "$LINK_AGAIN" != 0 ] || [ "$LATE_ALERT" != 0 ]; then
  echo "::warning::late iOS link alert (B62): link asked again $LINK_AGAIN time(s), stray alert cancelled $LATE_ALERT time(s)"
fi

# --- Diagnostics (always printed, whatever failed above) ---
sh ../.github/scripts/print-failure-shots.sh e2e-ios
sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/debug e2e-ios/out e2e-ios/maestro-home
echo "--- iOS crash reports for Camfident (simulator)"
# Newest first by time; the report names (Camfident-<date>.ips) contain no spaces.
# shellcheck disable=SC2012
for f in $(ls -t ~/Library/Logs/DiagnosticReports/Camfident* 2>/dev/null | head -n 3); do echo "=== $f"; head -c 6000 "$f"; echo; done
# The XCTest driver's own lines ("... (error: (null))") are dropped: on acc191c they were all 80 lines.
xcrun simctl spawn "$UDID" log show --start "$LOG_START" --predicate 'process == "Camfident"' --style compact 2>/dev/null | grep -v 'com.apple.dt.xctest' | grep -i -E 'error|fault|exception|crash' | tail -n 80 || true

# --- iPad: the tour is non-gating (screenshots only); flow 20 is the gate ipad-flow20 ---
echo "--- iPad tour (08, non-gating)"
IPAD=$(xcrun simctl list -j | python3 ../.github/scripts/ios-sim-udid.py "$IOS_SIM_IPAD" "$IOS_SIM_RUNTIME")
if [ -n "$IPAD" ]; then
  echo "iPad simulator: $IOS_SIM_IPAD, $IOS_SIM_RUNTIME, $IPAD"
  xcrun simctl shutdown "$UDID" || true
  xcrun simctl boot "$IPAD" || echo "simctl boot $IPAD exited non-zero (already booted?)"
  xcrun simctl bootstatus "$IPAD" -b >/dev/null || echo "::warning::simctl bootstatus failed for the iPad simulator"
  xcrun simctl install "$IPAD" "$APP" || echo "::warning::could not install Camfident.app on the iPad simulator"
  xcrun simctl launch "$IPAD" "$BUNDLE" ; sleep 20
  mkdir -p e2e-ios/ipad
  if maestro --device "$IPAD" test -e SHOT=ipad .maestro/08-tour.yaml --test-output-dir e2e-ios/out-ipad; then echo "iPad tour: PASS"
  else echo "iPad tour: FAIL (non-gating)"; xcrun simctl io "$IPAD" screenshot e2e-ios/ipad/screenshot-ipad-failure.png || true; fi
  find e2e-ios/out-ipad screenshots -name '08-ipad-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e-ios/ipad/screenshot-$(basename "$f")"; done

  # B49: store path, record entry without a camera and paywall (flow 20), portrait then landscape.
  # GATING (gate ipad-flow20): both orientations passed on 9 ios-e2e runs in a row (acc191c to
  # ebdd4a7, run IDs in docs/plans/2026-12-13-e2e-gating-tally.md) and the 20-*.png screenshots were
  # reviewed for a usable layout in both. No retry: one failing orientation fails the gate.
  echo "--- iPad flow 20 (store path, record entry, paywall; portrait and landscape; gating)"
  IPAD_CODE=0
  for o in portrait:PORTRAIT landscape:LANDSCAPE_LEFT; do
    name=${o%%:*} ; orient=${o#*:}
    if maestro --device "$IPAD" test -e ORIENT="$orient" -e SHOT="ipad-$name" .maestro/20-ipad.yaml \
         --test-output-dir "e2e-ios/ipad/out-20-$name" --debug-output "e2e-ios/ipad/debug-20-$name"; then
      echo "iPad flow 20 ($name): PASS" | tee -a e2e-ios/ipad/flow20-results.txt
    else
      IPAD_CODE=1
      echo "iPad flow 20 ($name): FAIL" | tee -a e2e-ios/ipad/flow20-results.txt
      xcrun simctl io "$IPAD" screenshot "e2e-ios/ipad/screenshot-20-$name-failure.png" || true
    fi
    find "e2e-ios/ipad/out-20-$name" screenshots \( -name "20-ipad-$name-*.png" -o -name "store-ipad-$name-*.png" \) 2>/dev/null \
      | while read -r f; do cp "$f" "e2e-ios/ipad/screenshot-$(basename "$f")"; done
  done
  echo "iPad flow 20 overall: $([ "$IPAD_CODE" = 0 ] && echo PASS || echo FAIL)"
  echo "$IPAD_CODE" > e2e-ios/gates/ipad-flow20
  sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/ipad/debug-20-portrait e2e-ios/ipad/debug-20-landscape e2e-ios/ipad/out-20-portrait e2e-ios/ipad/out-20-landscape

  xcrun simctl shutdown "$IPAD" || true
  sh ../.github/scripts/print-failure-shots.sh e2e-ios/ipad
else
  # No gate file is written, so the gate ipad-flow20 reads DID NOT RUN and the job fails.
  echo "::error::no '$IOS_SIM_IPAD' simulator on runtime '$IOS_SIM_RUNTIME' on this runner: iPad tour and iPad flow 20 did not run (gate ipad-flow20; update IOS_SIM_IPAD in promptly-ci.yml)"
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
if [ -f e2e-ios/selftest/host-check-not-run ]; then
  echo "  selftest-host-check: DID NOT RUN (no ffmpeg on this runner; not gated in this run)"
fi

# --- B63: results table in the job summary and screenshot checks (report only: they print
# ::warning:: lines and never change the exit status decided below).
echo "--- results summary (report only)"
python3 ../.github/scripts/e2e-summary.py --platform iOS \
  --junit core:gating:e2e-ios/report.xml \
  --junit new:gating:e2e-ios/junit/new.xml \
  --junit dark-tour:non-gating:e2e-ios/junit/tour-dark.xml \
  --junit large-text-tour:non-gating:e2e-ios/junit/tour-bigfont.xml \
  --results ipad:gating:e2e-ios/ipad/flow20-results.txt \
  --gates e2e-ios/gates --gate-names "$GATES" \
  --shots "dark tour:e2e-ios/dark:.maestro/08-tour.yaml" \
  --shots "large-text tour:e2e-ios/bigfont:.maestro/08-tour.yaml" \
  || echo "::warning::e2e-summary.py failed (report only)"

if [ "$CODE" = 0 ] && [ -n "$GATES_FAILED" ]; then
  echo "::error::promoted e2e group(s) failed or did not run:$GATES_FAILED (see the log sections above)"
  exit 1
fi
exit "$CODE"
