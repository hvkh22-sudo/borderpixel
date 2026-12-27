#!/bin/sh
# B104: iOS cold start on the simulator, report only (simulator timings are too noisy to gate on; this
# is the counterpart of startup-android.sh's median of 5).
# Each run: `xcrun simctl terminate`, a short settle, then the time from just before `xcrun simctl
# launch` to the app's "[startup] first-render" line (src/services/startupMarker.ts: logged once when
# the root layout first renders, a fixed text with no data). The line's time is its own timestamp in
# the simulator log, read live with `log stream` (console.info reaches os_log at Info level, which
# `log show` does not keep), so the polling interval here does not add to the measurement. The
# simulator shares the Mac's clock. Prints each run, then
#   iOS cold start median: N ms (simulator, not a phone)
# or, when no run saw the line (an app built before the marker, or the stream did not attach):
#   iOS cold start median: INCONCLUSIVE (...)
# Always exits 0. Bounded: every simctl call runs under run-capped.sh (the macOS runner has no
# `timeout`), each wait for the line is capped (STARTUP_WAIT_S, 30 s), two runs in a row without the
# line end the loop, and the whole step stops starting runs after STARTUP_BUDGET_S (180 s).
# Usage (from promptly/, by ios-stress.sh in promptly-ios-stress only): startup-ios.sh <udid> [bundle id]
# Also: startup-ios.sh --median MS [MS...] prints only the median of the given times (the Jest test
# checks the rounding with fixed values that way).
# Env (tests): STARTUP_RUNS (5), STARTUP_SETTLE_S (3), STARTUP_OUT (e2e-stress), and the two above.
# Median of whole-millisecond times on stdin, one per line: the middle one, or the mean of the two
# middle ones rounded half up. Prints nothing for no input.
median() {
  grep -E '^[0-9]+$' | sort -n \
    | awk '{ a[NR] = $1 } END { if (NR == 0) exit; if (NR % 2) print a[(NR + 1) / 2]; else print int((a[NR / 2] + a[NR / 2 + 1]) / 2 + 0.5) }'
}
if [ "$1" = --median ]; then
  shift
  echo "$*" | tr ' ' '\n' | median
  exit 0
fi
UDID=$1
BUNDLE=${2:-com.borderpixel.teleprompter}
HERE=$(cd "$(dirname "$0")" && pwd)
MARKER='[startup] first-render'
RUNS=${STARTUP_RUNS:-5}
WAIT=${STARTUP_WAIT_S:-30}
SETTLE=${STARTUP_SETTLE_S:-3}
BUDGET=${STARTUP_BUDGET_S:-180}
OUT_DIR=${STARTUP_OUT:-e2e-stress}
mkdir -p "$OUT_DIR"
LOG="$OUT_DIR/startup-ios-log.txt"
: > "$LOG"
# A marker line starts with its timestamp; `log stream`'s own header quotes the predicate and must not count.
LINE_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}.*\[startup\] first-render'
echo "--- iOS cold start (B104: simctl launch to the first-render log line, $RUNS runs, report only)"
t0s=$(date +%s)
left() { echo $(( BUDGET - ($(date +%s) - t0s) )); }
capped() {
  l=$(left)
  if [ "$l" -lt 1 ]; then echo 1; elif [ "$l" -lt "$1" ]; then echo "$l"; else echo "$1"; fi
}
count() { n=$(grep -c -E "$LINE_RE" "$LOG" 2>/dev/null); echo "${n:-0}"; }
now_ms() { python3 -c 'import time; print(int(time.time() * 1000))'; }
# Milliseconds since the epoch of a log line's timestamp: "YYYY-MM-DD HH:MM:SS.fff" in local time
# (--style compact), or with a +hhmm offset (ndjson). Empty when there is none.
line_ms() {
  python3 - "$1" <<'PY'
import re, sys, time, datetime
m = re.search(r"(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d+)?([+-]\d{4})?", sys.argv[1])
if m:
    d = datetime.datetime.strptime(m.group(1) + " " + m.group(2), "%Y-%m-%d %H:%M:%S")
    frac = float("0" + (m.group(3) or ".0"))
    if m.group(4):
        sign = 1 if m.group(4)[0] == "+" else -1
        off = sign * (int(m.group(4)[1:3]) * 3600 + int(m.group(4)[3:5]) * 60)
        epoch = (d - datetime.datetime(1970, 1, 1)).total_seconds() - off
    else:
        epoch = time.mktime(d.timetuple())
    print(int(round((epoch + frac) * 1000)))
PY
}

if ! command -v xcrun > /dev/null 2>&1; then
  echo "no xcrun (not a macOS runner): not measured"
  echo "iOS cold start median: INCONCLUSIVE (not measured; simulator, not a phone)"
  exit 0
fi
# The predicate names the message only (not the process), so a renamed app binary still matches.
xcrun simctl spawn "$UDID" log stream --level info --style compact \
  --predicate "eventMessage CONTAINS \"$MARKER\"" >> "$LOG" 2> /dev/null &
STREAM=$!
sleep 2
TIMES=""
SEEN=0
LAST_RC=0
MISSES=0
i=1
while [ "$i" -le "$RUNS" ]; do
  if [ "$(left)" -lt 5 ]; then
    echo "::warning::B104 cold start: ${BUDGET}s budget used up; runs from $i on skipped (report only)"
    break
  fi
  sh "$HERE/run-capped.sh" "$(capped 20)" xcrun simctl terminate "$UDID" "$BUNDLE" > /dev/null 2>&1
  sleep "$SETTLE"
  n0=$(count)
  start=$(now_ms)
  sh "$HERE/run-capped.sh" "$(capped 30)" xcrun simctl launch "$UDID" "$BUNDLE" > "$OUT_DIR/startup-ios-launch-$i.txt" 2>&1
  rc=$?
  LAST_RC=$rc
  w=$(capped "$WAIT")
  waited=0
  found=0
  while :; do
    if [ "$(count)" -gt "$n0" ]; then found=1; break; fi
    [ "$waited" -ge "$w" ] && break
    sleep 1
    waited=$((waited + 1))
  done
  if [ "$found" = 1 ]; then
    SEEN=$((SEEN + 1))
    MISSES=0
    line=$(grep -E "$LINE_RE" "$LOG" | sed -n "$((n0 + 1))p")
    at=$(line_ms "$line")
    ms=""
    [ -n "$at" ] && ms=$((at - start))
    # A time outside 0-120 s means the log's clock or time zone was not the one assumed: not a result.
    if [ -n "$ms" ] && [ "$ms" -ge 0 ] && [ "$ms" -le 120000 ]; then
      echo "run $i: $ms ms"
      TIMES="$TIMES $ms"
    else
      echo "run $i: first-render line seen but its time is not usable (launch at $start ms, line: $line)"
    fi
  else
    MISSES=$((MISSES + 1))
    echo "run $i: no first-render line within ${w}s (simctl launch exit $rc)"
    if [ "$MISSES" -ge 2 ]; then
      echo "two runs in a row without the line: runs from $((i + 1)) on skipped"
      break
    fi
  fi
  i=$((i + 1))
done
# Stop the stream: TERM (a background command of a non-interactive sh ignores INT), then KILL if it is
# still there after up to 2 s, so no stream outlives this step.
kill "$STREAM" 2> /dev/null
k=0
while [ "$k" -lt 2 ] && kill -0 "$STREAM" 2> /dev/null; do sleep 1; k=$((k + 1)); done
kill -9 "$STREAM" 2> /dev/null
N=$(echo "$TIMES" | tr ' ' '\n' | grep -c -E '^[0-9]+$')
MEDIAN=$(echo "$TIMES" | tr ' ' '\n' | median)
echo "first-render lines seen: $SEEN; usable runs: $N of $RUNS"
if [ -n "$MEDIAN" ]; then
  echo "iOS cold start median: $MEDIAN ms (simulator, not a phone)"
else
  # Why there is no result: the line was seen but no time was usable, the launch itself failed or timed
  # out, or the launch worked and the line never came (an app built before the marker, or no stream).
  if [ "$SEEN" -gt 0 ]; then
    WHY="first-render lines seen but none had a usable time (log clock or time zone not as assumed)"
  elif [ "$LAST_RC" = 124 ]; then
    WHY="simctl launch did not return within its cap"
  elif [ "$LAST_RC" != 0 ]; then
    WHY="simctl launch failed (exit $LAST_RC)"
  else
    WHY="no first-render line in the simulator log: the app under test may predate the B104 marker"
  fi
  echo "iOS cold start median: INCONCLUSIVE ($WHY; simulator, not a phone)"
fi
exit 0
