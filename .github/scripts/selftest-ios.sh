#!/bin/sh
# Media self-test on the iOS Simulator. Run from promptly/ with the app installed.
# Usage: selftest-ios.sh <udid>. Runs Maestro flow 16, prints the app's own report, then copies the
# outputs out of the app's data container and checks them on the host (captions drawn, audio timing:
# the app checks timing itself only on Android). Always exits 0; ios-e2e.sh folds the gates into the exit.
# Gates (B45 / IOS-GATES; 0 = pass in e2e-ios/gates/<name>, as selftest-android.sh does in one gate):
#   selftest-flow16      the flow's exit;
#   selftest-report      the app's report says 'media self-test (ios): PASS' (no report is a failure);
#   selftest-host-check  the host check says 'host check: PASS', only when ffmpeg is available. The
#     host check needs ffmpeg from Homebrew, which this runner does not always have: without it the
#     check DID NOT RUN, a ::warning:: says so, and the marker e2e-ios/selftest/host-check-not-run tells
#     ios-e2e.sh to leave that gate out for this run. Evidence: docs/plans/2026-12-13-e2e-gating-tally.md.
UDID="$1"
echo "--- media self-test (flow 16; gating: the flow's exit, the app's report, the host check when ffmpeg is available)"
maestro --device "$UDID" test .maestro/16-media-selftest.yaml --test-output-dir e2e-ios/out-selftest
FLOW=$?
echo "self-test flow exit: $FLOW"
mkdir -p e2e-ios/gates && echo "$FLOW" > e2e-ios/gates/selftest-flow16
# The failed step's screenshot and commands go to the log: the artifact cannot be opened everywhere.
[ "$FLOW" = 0 ] || sh ../.github/scripts/print-e2e-diagnostics.sh e2e-ios/out-selftest
# A native crash ends the flow without a result: print the crashing thread of the newest report.
IPS=$(ls -t ~/Library/Logs/DiagnosticReports/Camfident*.ips 2>/dev/null | head -n 1)
if [ -n "$IPS" ] && [ "$IPS" -nt .maestro/16-media-selftest.yaml ]; then
  echo "--- crash report $IPS"
  python3 ../.github/scripts/ips-summary.py "$IPS"
fi
mkdir -p e2e-ios/selftest
# Nothing left from an earlier local run may pass a gate below.
rm -f e2e-ios/selftest/report.txt e2e-ios/selftest/host-check.txt e2e-ios/selftest/host-check-not-run
[ -f screenshots/16-selftest.png ] && cp screenshots/16-selftest.png e2e-ios/selftest/screenshot-16-selftest.png
C=$(xcrun simctl get_app_container "$UDID" com.borderpixel.teleprompter data 2>/dev/null)
D="$C/Library/Caches/selftest"
echo "--- app report ($D/report.txt)"
cat "$D/report.txt" 2>/dev/null || echo "(no report file)"
echo
for f in clip.mp4 burnin.mp4 mux.mp4 report.txt; do cp "$D/$f" "e2e-ios/selftest/$f" 2>/dev/null || echo "(could not copy $f)"; done
echo "--- host check of the outputs"
command -v ffmpeg >/dev/null || HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew install --quiet ffmpeg >/dev/null 2>&1 || true
if command -v ffmpeg >/dev/null; then
  python3 ../.github/scripts/selftest-verify.py e2e-ios/selftest | tee e2e-ios/selftest/host-check.txt
  HOST=0
  grep -q '^host check: PASS' e2e-ios/selftest/host-check.txt || { HOST=1; echo "self-test gate: the host check did not pass"; }
  echo "host check (gating): $([ "$HOST" = 0 ] && echo PASS || echo FAIL)"
  echo "$HOST" > e2e-ios/gates/selftest-host-check
else
  echo "::warning::media self-test (ios): ffmpeg is not available on this runner, so the host check DID NOT RUN (not gated in this run)"
  : > e2e-ios/selftest/host-check-not-run
fi
REPORT=0
# The app rewrites report.txt before each native step with the summary so far plus a "(running: <step>)"
# line, so a crash or hang mid-step can leave a PASS first line: an unfinished report fails the gate.
if ! grep -q '^media self-test (ios): PASS' e2e-ios/selftest/report.txt 2>/dev/null; then
  REPORT=1; echo "self-test gate: the app's report is missing or not PASS"
elif grep -q '^(running:' e2e-ios/selftest/report.txt; then
  REPORT=1; echo "self-test gate: the app's report is unfinished (a step was still running)"
fi
echo "media self-test report (gating): $([ "$REPORT" = 0 ] && echo PASS || echo FAIL)"
echo "$REPORT" > e2e-ios/gates/selftest-report
exit 0
