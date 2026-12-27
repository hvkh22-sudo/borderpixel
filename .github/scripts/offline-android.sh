#!/bin/sh
# Offline pass on the Android emulator (B48). NON-GATING: it always exits 0 and the log is the result
# ("offline <flow>: PASS/FAIL"). On promptly-upgrade runs 49176160130 and 49214478764 (12-14):
# 3 of 4 (06-paywall failed) then 4 of 4. Promote it only after a longer record of green runs (docs/plans/2026-12-13-e2e-gating-tally.md).
# Turns Wi-Fi and mobile data off, runs flows 01, 06 and 13 and the offline paywall check
# (.maestro/offline/paywall-offline.yaml), then turns the network back on, also when a flow fails or
# the script is interrupted.
# Run from promptly/ on a booted emulator with the app installed. Flow 01 clears the app's data, so
# run it after anything that needs data made earlier. Called by promptly-upgrade.yml today.
APP=com.borderpixel.teleprompter
OUT=e2e/offline
mkdir -p "$OUT"

net() {
  adb shell svc wifi "$1" >/dev/null 2>&1
  adb shell svc data "$1" >/dev/null 2>&1
}
online() {
  # The system's own view (ICMP ping does not leave the emulator's user-mode network even when it is
  # online, so it cannot tell). Maestro talks to the emulator over adb, which this does not cut.
  if adb shell dumpsys connectivity 2>/dev/null | grep -i -m 1 'Active default network' | grep -q -i 'none'; then
    echo offline
  else
    echo online
  fi
}
trap 'net enable' EXIT
trap 'net enable; exit 0' INT TERM

echo "--- offline pass (01, 06, 13, offline paywall; non-gating)"
echo "network on the emulator before: $(online)"
adb logcat -c
net disable
sleep 5
STATE=$(online)
echo "network on the emulator after svc wifi/data disable: $STATE"
if [ "$STATE" != "offline" ]; then
  echo "offline pass: SKIPPED (the emulator still reports a network, so the flows would not run offline)" | tee "$OUT/result.txt"
  exit 0
fi

pass=0
fail=0
for f in 01-first-run 06-paywall 13-prepare-takes offline/paywall-offline; do
  name=$(basename "$f")
  if maestro test ".maestro/$f.yaml" --test-output-dir "$OUT/out-$name"; then
    echo "offline $name: PASS"; pass=$((pass + 1))
  else
    echo "offline $name: FAIL (non-gating)"; fail=$((fail + 1))
    adb exec-out screencap -p > "$OUT/screenshot-offline-$name-failure.png"
  fi
done
echo "--- crash lines naming this app during the offline pass (0 = no crash)"
adb logcat -d -v brief 2>/dev/null | grep -c -E "(Cmdline|Process): $APP([^A-Za-z0-9._]|\$)|Process $APP .* has died" || true

net enable
sleep 5
echo "network on the emulator after re-enabling: $(online)"
echo "offline pass: $pass passed, $fail failed (non-gating)" | tee "$OUT/result.txt"
exit 0
