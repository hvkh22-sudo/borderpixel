#!/bin/sh
# Stand-in for GNU `timeout` on the macOS runners, which have none: runs a command and stops it once it
# has run for SECONDS (SIGTERM, then SIGKILL 3 s later if it is still there).
# Usage: run-capped.sh SECONDS COMMAND [ARG...]
# Exit status: the command's own, or 124 (as GNU timeout) when it was stopped at the limit.
# The command's output goes where this script's goes. The watcher polls once a second, has its output
# on /dev/null (so it never holds a pipe open) and is stopped as soon as the command ends.
# Only the direct child is signalled: `maestro` (the Gradle start script) execs java, so that is Maestro.
# Used by the report-only iOS steps of promptly-ios-stress (a11y-hierarchy-ios.sh, startup-ios.sh).
LIMIT=$1
shift
case "$LIMIT" in '' | *[!0-9]*) echo "run-capped.sh: SECONDS must be a whole number, got '$LIMIT'" >&2; exit 2 ;; esac
[ "$LIMIT" -ge 1 ] || LIMIT=1
FLAG=$(mktemp "${TMPDIR:-/tmp}/run-capped.XXXXXX") || exit 2
rm -f "$FLAG"
"$@" &
PID=$!
(
  i=0
  while [ "$i" -lt "$LIMIT" ]; do
    sleep 1
    kill -0 "$PID" 2>/dev/null || exit 0
    i=$((i + 1))
  done
  : > "$FLAG"
  kill -TERM "$PID" 2>/dev/null
  j=0
  while [ "$j" -lt 3 ]; do
    sleep 1
    kill -0 "$PID" 2>/dev/null || exit 0
    j=$((j + 1))
  done
  kill -KILL "$PID" 2>/dev/null
) < /dev/null > /dev/null 2>&1 &
WATCHER=$!
wait "$PID"
RC=$?
# The watcher would end within a second by itself; stop it now (its last `sleep 1` may outlive it by
# under a second, with no terminal or pipe attached).
kill "$WATCHER" 2>/dev/null
if [ -f "$FLAG" ]; then
  rm -f "$FLAG"
  exit 124
fi
exit "$RC"
