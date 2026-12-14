#!/bin/sh
# B87: lists clickable elements without an accessibility label on the main screens of the Android app.
# For each screen a small navigation flow (.maestro/a11y/<screen>.yaml) brings the app there, then
# `maestro hierarchy` dumps the view tree to e2e/a11y/<screen>.json and unlabeled-clickables.py prints a
# count per screen and one ::warning:: per unlabeled clickable.
# NON-GATING, report only: always exits 0; a failed flow or dump is printed and the next screen runs.
# Every command is capped (`timeout`) and the whole step stops starting new screens after BUDGET
# seconds, so it cannot hold the android-e2e job near its time limit.
# Run from promptly/ by android-e2e.sh, after the new-flows step (system language English).
# iOS is not wired: a hang there could not be capped the same way (no `timeout` on the macOS runner).
echo "--- unlabeled clickables on the main screens (B87, non-gating)"
mkdir -p e2e/a11y
BUDGET=420
t0=$(date +%s)
ARGS=""
# setup must come right before record: record.yaml starts from the Setup screen without a relaunch.
for s in home setup record settings; do
  if [ $(( $(date +%s) - t0 )) -ge "$BUDGET" ]; then
    echo "::warning::B87 hierarchy step: ${BUDGET}s budget used up; screens from '$s' on skipped (report only)"
    break
  fi
  if timeout 180 maestro test ".maestro/a11y/$s.yaml" --test-output-dir e2e/out-a11y > "e2e/a11y/$s-flow.log" 2>&1; then
    echo "a11y $s: screen reached"
  else
    echo "a11y $s: navigation flow failed (non-gating); dumping whatever is on screen. Last lines:"
    tail -n 5 "e2e/a11y/$s-flow.log"
  fi
  if timeout 90 maestro hierarchy > "e2e/a11y/$s.json" 2> "e2e/a11y/$s.err"; then
    ARGS="$ARGS $s=e2e/a11y/$s.json"
  else
    echo "::warning::B87: maestro hierarchy failed on '$s' (report only):"
    tail -n 5 "e2e/a11y/$s.err"
  fi
done
echo "hierarchy step took $(( $(date +%s) - t0 ))s"
if [ -n "$ARGS" ]; then
  # Word splitting of ARGS is intended: one SCREEN=FILE argument per screen (no spaces in them).
  # shellcheck disable=SC2086
  python3 ../.github/scripts/unlabeled-clickables.py $ARGS || echo "::warning::unlabeled-clickables.py failed (report only)"
else
  echo "::warning::B87: no view hierarchy was dumped (report only)"
fi
exit 0
