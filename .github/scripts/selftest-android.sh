#!/bin/sh
# Media self-test on the Android emulator. Run from promptly/, emulator up, app installed. Runs
# Maestro flow 16 (Diagnostics › Media self-test), prints the app's own report, then pulls the
# outputs (the emulator image allows adb root) and checks them on the host.
# Always exits 0. Run it last: adb root restarts adbd.
# B45: gating. The result goes to e2e/gates/selftest (0 = pass) and android-e2e.sh folds it into the
# job's exit: the flow must pass, the app's report must say PASS and the host check must say PASS.
# No report or no host check (ffmpeg missing) counts as a failure: nothing was checked. Evidence and
# run IDs: docs/plans/2026-12-13-e2e-gating-tally.md.
echo "--- media self-test (flow 16, gating)"
maestro test .maestro/16-media-selftest.yaml --test-output-dir e2e/out-selftest
FLOW=$?
echo "self-test flow exit: $FLOW"
mkdir -p e2e/selftest
[ -f screenshots/16-selftest.png ] && cp screenshots/16-selftest.png e2e/selftest/screenshot-16-selftest.png
adb root >/dev/null 2>&1 ; sleep 3 ; adb wait-for-device
D=/data/data/com.borderpixel.teleprompter/cache/selftest
echo "--- app report ($D/report.txt)"
adb shell cat "$D/report.txt" 2>/dev/null | tr -d '\r' > e2e/selftest/report.txt
if grep -q '^media self-test' e2e/selftest/report.txt; then cat e2e/selftest/report.txt; else echo "(no report file)"; fi
echo
# burnin-rtl.mp4 and burnin-highlight.mp4: B118 report-only cases (host check reports them, never gates).
for f in clip.mp4 burnin.mp4 mux.mp4 burnin-rtl.mp4 burnin-highlight.mp4; do adb pull "$D/$f" "e2e/selftest/$f" >/dev/null 2>&1 || echo "(could not pull $f)"; done
echo "--- host check of the outputs"
if command -v ffmpeg >/dev/null; then python3 ../.github/scripts/selftest-verify.py e2e/selftest | tee e2e/selftest/host-check.txt; else echo "ffmpeg not installed: host check skipped"; fi
echo "--- crash buffer after the self-test"
adb logcat -d -b crash 2>/dev/null | tail -n 80
RC=0
[ "$FLOW" = 0 ] || { RC=1; echo "self-test gate: the flow failed"; }
grep -q '^media self-test (android): PASS' e2e/selftest/report.txt || { RC=1; echo "self-test gate: the app's report is missing or not PASS"; }
grep -q '^host check: PASS' e2e/selftest/host-check.txt 2>/dev/null || { RC=1; echo "self-test gate: the host check did not run or did not pass"; }
echo "self-test (gating): $([ "$RC" = 0 ] && echo PASS || echo FAIL)"
mkdir -p e2e/gates && echo "$RC" > e2e/gates/selftest
exit 0
