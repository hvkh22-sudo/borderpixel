#!/bin/sh
# Host tools for the Android emulator jobs (ImageMagick, ffmpeg), installed with apt in the background
# so a slow Ubuntu mirror does not hold up the emulator. Report only: this script always exits 0.
#
# Why: the install used to be its own step before the emulator. It normally takes 10-45 s, but it
# took 459 s, 506 s, 1113 s and 1237 s in 4 of about 120 runs (1e3d97a, 3a66984, 191a219), apt silent
# while it waited on the mirror. android-e2e's flows take 49-51 of its 60 minutes, so the 1113 s and
# 1237 s stalls ran the job out of time (3a66984 and 191a219, both at "Play store screenshots (he)").
# Started first, the install now overlaps the emulator boot and the core flows (about 25 minutes);
# each script waits for it only right before it first needs a tool.
#
#   host-tools.sh start <tool> [<tool> ...]   tools: imagemagick, ffmpeg. Returns at once.
#   host-tools.sh wait <max-seconds>          waits until the install ended (or the limit); prints
#                                             how it ended, and the apt log tail when it failed or is
#                                             still running. Never fails: a tool that is still missing
#                                             fails the check that needs it, visibly, as before.
# State lives in $HOST_TOOLS_DIR (default /tmp/promptly-host-tools): done = "<install exit> <seconds> [<update exit>]".
DIR=${HOST_TOOLS_DIR:-/tmp/promptly-host-tools}
case "$1" in
  start)
    shift
    mkdir -p "$DIR" && rm -f "$DIR/done" "$DIR/done.tmp" "$DIR/apt.log"
    NEED=""
    for t in "$@"; do
      case "$t" in
        imagemagick) command -v magick >/dev/null 2>&1 || command -v convert >/dev/null 2>&1 || NEED="$NEED imagemagick" ;;
        ffmpeg) command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1 || NEED="$NEED ffmpeg" ;;
        *) echo "::warning::host-tools.sh: unknown tool '$t' ignored" ;;
      esac
    done
    if [ -z "$NEED" ]; then
      echo "0 0" > "$DIR/done"
      echo "host tools: already installed ($*)"
      exit 0
    fi
    echo "host tools: installing$NEED in the background (log: $DIR/apt.log)"
    # Every descriptor is redirected, so the step does not wait on the background job's output.
    # A failed `apt-get update` does not stop the install: it exits 100 when any one source fails, e.g.
    # packages.microsoft.com answering 403 for Ubuntu 26.04 on the runner image (run 50706380796), while
    # the Ubuntu lists it did fetch still install ffmpeg. The install's own exit decides; a tool that is
    # still missing fails the check that needs it, as before.
    (
      T0=$(date +%s)
      sudo apt-get update -qq -o Acquire::Retries=3
      URC=$?
      [ "$URC" = 0 ] || echo "apt-get update exited $URC (a source could not be fetched); installing from the lists it did fetch"
      sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq -o Acquire::Retries=3 -o DPkg::Lock::Timeout=300 $NEED
      RC=$?
      echo "$RC $(( $(date +%s) - T0 )) $URC" > "$DIR/done.tmp" && mv "$DIR/done.tmp" "$DIR/done"
    ) < /dev/null > "$DIR/apt.log" 2>&1 &
    exit 0
    ;;
  wait)
    MAX=${2:-600}
    T0=$(date +%s)
    while [ ! -f "$DIR/done" ]; do
      if [ ! -d "$DIR" ]; then
        echo "::warning::host tools: never started (no $DIR); going on without waiting"
        exit 0
      fi
      if [ $(( $(date +%s) - T0 )) -ge "$MAX" ]; then
        echo "::warning::host tools: still installing after a ${MAX}s wait; going on (a check that needs them may fail). apt log tail:"
        tail -n 20 "$DIR/apt.log" 2>/dev/null
        exit 0
      fi
      sleep 5
    done
    read -r RC SECS URC < "$DIR/done"
    WAITED=$(( $(date +%s) - T0 ))
    if [ "$RC" = 0 ]; then
      echo "host tools: ready (install took ${SECS}s; waited ${WAITED}s here)"
      if [ -n "$URC" ] && [ "$URC" != 0 ]; then
        echo "::warning::host tools: apt-get update exited $URC (a package source failed); the install still succeeded. apt log tail:"
        tail -n 20 "$DIR/apt.log" 2>/dev/null
      fi
    else
      echo "::warning::host tools: apt exited $RC after ${SECS}s (a check that needs them may fail). apt log tail:"
      tail -n 20 "$DIR/apt.log" 2>/dev/null
    fi
    exit 0
    ;;
  *)
    echo "usage: host-tools.sh start <tool>... | wait <max-seconds>"
    exit 0
    ;;
esac
