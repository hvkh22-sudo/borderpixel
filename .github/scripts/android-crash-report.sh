#!/bin/sh
# Native crash details for the app, from the emulator: the crash log buffer and the newest
# tombstones (stack of the crashing thread). Printed to the job log; never fails the step.
echo "--- Android crash buffer (logcat -b crash)"
adb logcat -d -b crash -v time 2>/dev/null | tail -n 80 || true
adb root >/dev/null 2>&1 ; sleep 2
for t in $(adb shell 'ls -t /data/tombstones 2>/dev/null | grep -v pb | head -n 2' | tr -d '\r'); do
  if adb shell "grep -q 'com.borderpixel.teleprompter' /data/tombstones/$t" 2>/dev/null; then
    echo "=== TOMBSTONE $t"
    adb shell "head -n 90 /data/tombstones/$t" 2>/dev/null | tr -d '\r'
  fi
done
exit 0
