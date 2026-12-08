#!/bin/sh
# Media self-test on the Android emulator (non-gating while new). Run from promptly/, emulator up,
# app installed. Runs Maestro flow 16 (Diagnostics › Media self-test), prints the app's own report,
# then pulls the outputs (the emulator image allows adb root) and checks them on the host.
# Always exits 0. Run it last: adb root restarts adbd.
echo "--- media self-test (flow 16, non-gating)"
maestro test .maestro/16-media-selftest.yaml --test-output-dir e2e/out-selftest
echo "self-test flow exit: $?"
mkdir -p e2e/selftest
[ -f screenshots/16-selftest.png ] && cp screenshots/16-selftest.png e2e/selftest/screenshot-16-selftest.png
adb root >/dev/null 2>&1 ; sleep 3 ; adb wait-for-device
D=/data/data/app.promptly.placeholder/cache/selftest
echo "--- app report ($D/report.txt)"
adb shell cat "$D/report.txt" 2>/dev/null || echo "(no report file)"
echo
for f in clip.mp4 burnin.mp4 mux.mp4; do adb pull "$D/$f" "e2e/selftest/$f" >/dev/null 2>&1 || echo "(could not pull $f)"; done
echo "--- host check of the outputs"
if command -v ffmpeg >/dev/null; then python3 ../.github/scripts/selftest-verify.py e2e/selftest; else echo "ffmpeg not installed: host check skipped"; fi
echo "--- crash buffer after the self-test"
adb logcat -d -b crash 2>/dev/null | tail -n 80
exit 0
