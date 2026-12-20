#!/bin/sh
# Stand-in for GNU `timeout` on the macOS runners, which have none: runs a command and stops it once it
# has run for SECONDS (SIGTERM, then SIGKILL 3 s later if it is still there).
# Usage: run-capped.sh SECONDS COMMAND [ARG...]
# Exit status: the command's own, or 124 (as GNU timeout) when it was stopped at the limit.
# The command runs in the FOREGROUND, with this script's stdin, stdout and signal dispositions, like
# `timeout --foreground`; only the watcher runs in the background. The first version started the command
# itself with `&`: a background command of a non-interactive shell gets stdin from /dev/null and SIGINT
# and SIGQUIT ignored, and its children inherit the ignored signals. On the first CI run of the iOS a11y
# sweep (promptly-ios-stress run 50229916444) every Maestro call started that way hung after its last
# command (a flow whose steps had all completed, `maestro hierarchy`, a one-line launch flow), while the
# same Maestro started in the foreground by ios-stress.sh worked. The command writes its PID to a file
# (sh -c 'echo $$; exec ...'), so the watcher signals the command itself; `maestro` (the Gradle start
# script) execs java, so that is Maestro. The watcher polls once a second, has its output on /dev/null
# (so it never holds a pipe open) and is stopped as soon as the command ends.
# Used by the report-only iOS steps of promptly-ios-stress (a11y-hierarchy-ios.sh, startup-ios.sh).
LIMIT=$1
shift
case "$LIMIT" in '' | *[!0-9]*) echo "run-capped.sh: SECONDS must be a whole number, got '$LIMIT'" >&2; exit 2 ;; esac
[ "$LIMIT" -ge 1 ] || LIMIT=1
[ "$#" -ge 1 ] || { echo "run-capped.sh: no command given" >&2; exit 2; }
FLAG=$(mktemp "${TMPDIR:-/tmp}/run-capped.XXXXXX") || exit 2
PIDFILE=$(mktemp "${TMPDIR:-/tmp}/run-capped-pid.XXXXXX") || { rm -f "$FLAG"; exit 2; }
rm -f "$FLAG"
(
  # Wait (up to 10 s) for the command to write its PID; the limit counts from then.
  k=0
  PID=
  while [ "$k" -lt 50 ]; do
    PID=$(cat "$PIDFILE" 2>/dev/null)
    [ -n "$PID" ] && break
    sleep 0.2
    k=$((k + 1))
  done
  [ -n "$PID" ] || exit 0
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
# shellcheck disable=SC2016 # $$ and "$@" are for the inner shell
sh -c 'echo $$ > "$0"; exec "$@"' "$PIDFILE" "$@"
RC=$?
# The watcher would end within a second by itself; stop it now (its last `sleep` may outlive it by
# under a second, with no terminal or pipe attached).
kill "$WATCHER" 2>/dev/null
rm -f "$PIDFILE"
if [ -f "$FLAG" ]; then
  rm -f "$FLAG"
  exit 124
fi
exit "$RC"
