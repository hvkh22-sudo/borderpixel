#!/bin/sh
# Cold start time on the emulator (report only: emulator timings are too noisy to gate on).
# Runs `am start -W -S` five times and prints each TotalTime and the median. Always exits 0.
# Run from promptly/ with the emulator up and the app installed, while adb is connected (not while
# adbd restarts after `adb root`). Since N9 (2026-12-18) android-e2e-extra.sh runs it, near its end;
# android-e2e, which used 48-53 of its 60 minutes, no longer does.
PKG=com.borderpixel.teleprompter
echo "--- cold start (am start -W, 5 runs, report only)"
TIMES=""
i=1
while [ "$i" -le 5 ]; do
  t=$(adb shell am start -W -S -n "$PKG/.MainActivity" 2>/dev/null | tr -d '\r' | awk -F': ' '/TotalTime/ {print $2}')
  echo "run $i: ${t:-?} ms"
  [ -n "$t" ] && TIMES="$TIMES $t"
  sleep 3
  i=$((i + 1))
done
MEDIAN=$(echo "$TIMES" | tr ' ' '\n' | grep -E '^[0-9]+$' | sort -n | awk '{a[NR]=$1} END {if (NR) print a[int((NR+1)/2)]; else print "?"}')
echo "cold start median: $MEDIAN ms (emulator, not a phone)"
adb shell am force-stop "$PKG" >/dev/null 2>&1
exit 0
