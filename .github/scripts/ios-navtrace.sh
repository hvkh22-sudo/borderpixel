#!/bin/sh
# B62: capture the app's navigation trace ("[navtrace] ..." lines from src/services/navTrace.ts) while
# Maestro runs, and print it around the last export link when flow 14 fails. The app writes them with
# console.info, which os_log keeps at Info level only in memory, so a later `log show` (ios-link-log.sh)
# misses them; a live `log stream` sees them. The lines name routes and a link's first path segment
# only (no ids). `stop` prints how many lines were captured and how many app starts ("boot") they
# include: the positive control, since 0 means the capture itself did not work, not that the app was
# silent. Always exits 0 (report only).
# Usage: ios-navtrace.sh start <udid> <file>
#        ios-navtrace.sh stop <file>
#        ios-navtrace.sh show <file> <udid> <start, "YYYY-MM-DD HH:MM:SS">
PRED='process == "Promptly" AND eventMessage CONTAINS "[navtrace]"'
# A trace line has an event word after the tag; `log stream`'s own header line ("Filtering the log data
# using ...") quotes the predicate, tag included, and must not count.
LINE='\[navtrace\] [a-z]'
count() { n=$(grep -c "$1" "$2" 2>/dev/null); echo "${n:-0}"; }
case "$1" in
  start)
    UDID=$2; FILE=$3
    : > "$FILE"
    if ! command -v xcrun >/dev/null 2>&1; then echo "navtrace: no xcrun (not a macOS runner), not captured"; exit 0; fi
    # Also ask the simulator to keep the app's Info lines, for `show`'s fallback (may be refused).
    xcrun simctl spawn "$UDID" log config --subsystem com.facebook.react.log --mode 'level:info,persist:info' > /dev/null 2>&1
    xcrun simctl spawn "$UDID" log stream --level info --style compact --predicate "$PRED" >> "$FILE" 2> /dev/null &
    echo $! > "$FILE.pid"
    ;;
  stop)
    FILE=$2
    if [ -f "$FILE.pid" ]; then
      pid=$(cat "$FILE.pid")
      # SIGINT is how `log stream` is normally ended (it flushes); then make sure it is gone.
      kill -INT "$pid" 2> /dev/null
      sleep 2
      kill "$pid" 2> /dev/null
      rm -f "$FILE.pid"
    fi
    echo "navtrace: $(count "$LINE" "$FILE") line(s) captured, $(count '\[navtrace\] boot' "$FILE") app start(s) (positive control: 0 means the capture did not work)"
    ;;
  show)
    FILE=$2; UDID=$3; START=$4
    if [ "$(count "$LINE" "$FILE")" = 0 ] && command -v xcrun > /dev/null 2>&1; then
      echo "navtrace: nothing streamed; reading the stored log since $START"
      xcrun simctl spawn "$UDID" log show --info --start "$START" --style compact --predicate "$PRED" >> "$FILE" 2> /dev/null
    fi
    echo "--- navigation trace (B62) around the last export link (url = link reached JS, state = root routes,"
    echo "    transition-start/-end = native sheet presentation began/finished)"
    # Anchor on the last link that reached JS; without one, on the last export route in the stack.
    at=$(grep -n '\[navtrace\] url export' "$FILE" 2> /dev/null | tail -n 1 | cut -d: -f1)
    [ -n "$at" ] || at=$(grep -n -E '\[navtrace\] state .*export' "$FILE" 2> /dev/null | tail -n 1 | cut -d: -f1)
    if [ -z "$at" ]; then
      echo "(no export link or export route in the trace; its last 40 lines follow)"
      grep "$LINE" "$FILE" 2> /dev/null | tail -n 40
      exit 0
    fi
    # From a few lines before the link (app state, launch) to well after it (the late presentation).
    from=$((at - 8)); [ "$from" -lt 1 ] && from=1
    sed -n "${from},$((at + 40))p" "$FILE" | grep "$LINE"
    ;;
  *)
    echo "usage: ios-navtrace.sh start <udid> <file> | stop <file> | show <file> <udid> <start>"
    ;;
esac
exit 0
