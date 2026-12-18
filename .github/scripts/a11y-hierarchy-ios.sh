#!/bin/sh
# B87-ios: the iOS Simulator counterpart of a11y-hierarchy-android.sh. Walks Home, Setup, the record
# screen and Settings with the flows in .maestro/a11y/, dumps each screen with `maestro hierarchy` to
# <A11Y_OUT>/a11y/<screen>.json, and unlabeled-clickables.py --ios prints one line per screen and the
# total, "unlabeled clickables in total: N (simulator, English, report only; ...)". A screen with no dump
# (failed or cut by the budget) still gets a line, "<screen>: no result (...)".
# What counts on iOS: Maestro's iOS hierarchy has no clickable flag, so the candidates are leaf elements
# with a test id (see unlabeled-clickables.py). The record screen on the simulator has no camera: its
# flow waits for the camera-unavailable notice or the permission screen there, as flow 20 does, and
# its lines name the screen "record-no-camera" to say so.
# Report only (not a gate): always exits 0; a failed flow or dump is printed and the next screen runs.
# Time: BUDGET (A11Y_BUDGET_S, default 480 s) is a hard cap on the whole step. The macOS runner has no
# `timeout`, so each command runs under run-capped.sh with the smaller of its own cap (flow 240 s; the
# first flow 330 s, as the first Maestro command of the job also starts the XCTest driver, which may take
# up to MAESTRO_DRIVER_STARTUP_TIMEOUT, 240 s in the workflow; dump 90 s) and the budget left; a
# screen starts only with at least MIN_LEFT seconds left. So the step ends within BUDGET plus a few
# seconds (run-capped.sh's 3 s kill grace, its 1 s polling, the python report). Not measured on CI yet
# (Android: 187 s for the same four flows).
# Run from promptly/ by ios-stress.sh (part 0, promptly-ios-stress only; not in ios-e2e, which is near
# its time limit). Usage: a11y-hierarchy-ios.sh <udid>. A11Y_OUT (default e2e-stress) is the output dir.
UDID=$1
HERE=$(cd "$(dirname "$0")" && pwd)
echo "--- unlabeled clickables on the main screens (B87-ios, simulator, English, report only)"
OUT_DIR=${A11Y_OUT:-e2e-stress}
mkdir -p "$OUT_DIR/a11y"
BUDGET=${A11Y_BUDGET_S:-480}
MIN_LEFT=5
t0=$(date +%s)
left() { echo $(( BUDGET - ($(date +%s) - t0) )); }
# capped N: N, or the seconds left in the budget if fewer; never below 1.
capped() {
  l=$(left)
  if [ "$l" -lt 1 ]; then echo 1; elif [ "$l" -lt "$1" ]; then echo "$l"; else echo "$1"; fi
}
ARGS=""
NO_RESULT=""
FLOW_CAP=330
# setup must come right before record: record.yaml starts from the Setup screen without a relaunch.
SKIP=""
for s in home setup record settings; do
  # The record screen on the simulator is the camera-unavailable notice (or the permission screen).
  name=$s
  [ "$s" = record ] && name=record-no-camera
  if [ -n "$SKIP" ]; then
    NO_RESULT="$NO_RESULT $name"
    continue
  fi
  if [ "$(left)" -lt "$MIN_LEFT" ]; then
    echo "::warning::B87-ios hierarchy step: ${BUDGET}s budget used up; screens from '$s' on skipped (report only)"
    SKIP=1
    NO_RESULT="$NO_RESULT $name"
    continue
  fi
  cap=$FLOW_CAP
  FLOW_CAP=240
  if sh "$HERE/run-capped.sh" "$(capped "$cap")" maestro --device "$UDID" test ".maestro/a11y/$s.yaml" \
    --test-output-dir "$OUT_DIR/out-a11y" > "$OUT_DIR/a11y/$s-flow.log" 2>&1; then
    echo "a11y $s: screen reached"
  else
    echo "a11y $s: navigation flow failed or was cut by the budget (report only); dumping whatever is on screen. Last lines:"
    tail -n 5 "$OUT_DIR/a11y/$s-flow.log"
  fi
  if [ "$(left)" -lt 1 ]; then
    echo "::warning::B87-ios hierarchy step: ${BUDGET}s budget used up; no dump of '$s', screens from '$s' on skipped (report only)"
    SKIP=1
    NO_RESULT="$NO_RESULT $name"
    continue
  fi
  if sh "$HERE/run-capped.sh" "$(capped 90)" maestro --device "$UDID" hierarchy > "$OUT_DIR/a11y/$s.json" 2> "$OUT_DIR/a11y/$s.err"; then
    ARGS="$ARGS $name=$OUT_DIR/a11y/$s.json"
  else
    echo "::warning::B87-ios: maestro hierarchy failed or was cut by the budget on '$s' (report only):"
    tail -n 5 "$OUT_DIR/a11y/$s.err"
    NO_RESULT="$NO_RESULT $name"
  fi
done
echo "hierarchy step took $(( $(date +%s) - t0 ))s"
# One line per screen also when there is no dump (the counted screens' lines come from the python below).
for n in $NO_RESULT; do
  echo "$n: no result (no hierarchy dump: maestro failed or the budget ran out)"
done
if [ -n "$ARGS" ]; then
  # Word splitting of ARGS is intended: one SCREEN=FILE argument per screen (no spaces in them or in A11Y_OUT).
  # shellcheck disable=SC2086
  python3 "$HERE/unlabeled-clickables.py" --ios $ARGS || echo "::warning::unlabeled-clickables.py failed (report only)"
else
  echo "::warning::B87-ios: no view hierarchy was dumped (report only)"
  echo "unlabeled clickables in total: no result (simulator, English, report only)"
fi
exit 0
