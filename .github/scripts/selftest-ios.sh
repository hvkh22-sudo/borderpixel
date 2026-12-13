#!/bin/sh
# Media self-test on the iOS Simulator (non-gating while new). Run from promptly/ with the app
# installed. Usage: selftest-ios.sh <udid>. Runs Maestro flow 16, prints the app's own report, then
# copies the outputs out of the app's data container and checks them on the host (captions drawn,
# audio timing: the app checks timing itself only on Android). Always exits 0.
# B45: the flow's exit is gating on iOS (written to e2e-ios/gates/selftest-flow16, folded into the
# exit by ios-e2e.sh). The report and the host check stay reported only: the host check needs ffmpeg
# from Homebrew, which this runner does not always have. Evidence: docs/plans/2026-12-13-e2e-gating-tally.md.
UDID="$1"
echo "--- media self-test (flow 16; the flow's exit is gating, report and host check are not)"
maestro --device "$UDID" test .maestro/16-media-selftest.yaml --test-output-dir e2e-ios/out-selftest
FLOW=$?
echo "self-test flow exit: $FLOW"
mkdir -p e2e-ios/gates && echo "$FLOW" > e2e-ios/gates/selftest-flow16
# A native crash ends the flow without a result: print the crashing thread of the newest report.
IPS=$(ls -t ~/Library/Logs/DiagnosticReports/Promptly*.ips 2>/dev/null | head -n 1)
if [ -n "$IPS" ] && [ "$IPS" -nt .maestro/16-media-selftest.yaml ]; then
  echo "--- crash report $IPS"
  python3 ../.github/scripts/ips-summary.py "$IPS"
fi
mkdir -p e2e-ios/selftest
[ -f screenshots/16-selftest.png ] && cp screenshots/16-selftest.png e2e-ios/selftest/screenshot-16-selftest.png
C=$(xcrun simctl get_app_container "$UDID" app.promptly.placeholder data 2>/dev/null)
D="$C/Library/Caches/selftest"
echo "--- app report ($D/report.txt)"
cat "$D/report.txt" 2>/dev/null || echo "(no report file)"
echo
for f in clip.mp4 burnin.mp4 mux.mp4 report.txt; do cp "$D/$f" "e2e-ios/selftest/$f" 2>/dev/null || echo "(could not copy $f)"; done
echo "--- host check of the outputs"
command -v ffmpeg >/dev/null || HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew install --quiet ffmpeg >/dev/null 2>&1 || true
if command -v ffmpeg >/dev/null; then python3 ../.github/scripts/selftest-verify.py e2e-ios/selftest; else echo "ffmpeg not available: host check skipped"; fi
exit 0
