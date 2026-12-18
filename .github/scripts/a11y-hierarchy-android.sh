#!/bin/sh
# B87: lists clickable elements without an accessibility label on the main screens of the Android app.
# For each screen a small navigation flow (.maestro/a11y/<screen>.yaml) brings the app there, then
# `maestro hierarchy` dumps the view tree to <A11Y_OUT>/a11y/<screen>.json and unlabeled-clickables.py prints a
# count per screen and one ::warning:: per unlabeled clickable.
# Report only (not a gate): always exits 0; a failed flow or dump is printed and the next screen runs.
# Time: BUDGET (300 s) is a hard cap on the whole step, not only a check between screens. Each command's
# `timeout` is the smaller of its own cap (flow 180 s, dump 90 s) and the budget left, a screen starts
# only with at least MIN_LEFT seconds left, and the dump is skipped once the budget is gone. So the step
# ends within BUDGET plus a few seconds (process kill, the python report on four small JSON files).
# Context: it first ran inside the gating android-e2e job (71b6e9d: 187 s, 40 clickables on the four
# screens, none unlabeled), which then took 56.2 of its 60 minutes; so it now runs in android-e2e-extra,
# after that job's gated checks (B51, B53-B56, gating since N1) and before its report-only tours; the
# caller passes what is left of its own time budget if less. A11Y_BUDGET_S overrides BUDGET (the Jest test uses a few seconds with a fake
# `maestro`). A11Y_OUT (default e2e) is the directory it writes under: <A11Y_OUT>/a11y and
# <A11Y_OUT>/out-a11y. Run from promptly/ by android-e2e-extra.sh (system language English).
# iOS: a11y-hierarchy-ios.sh (B87-ios) in promptly-ios-stress, capped with run-capped.sh (no `timeout` on macOS).
echo "--- unlabeled clickables on the main screens (B87, non-gating)"
OUT_DIR=${A11Y_OUT:-e2e}
mkdir -p "$OUT_DIR/a11y"
BUDGET=${A11Y_BUDGET_S:-300}
MIN_LEFT=5
t0=$(date +%s)
left() { echo $(( BUDGET - ($(date +%s) - t0) )); }
# capped N: N, or the seconds left in the budget if fewer; never below 1, since `timeout 0` would mean
# no limit at all (the second can tick over between a check and this call).
capped() {
  l=$(left)
  if [ "$l" -lt 1 ]; then echo 1; elif [ "$l" -lt "$1" ]; then echo "$l"; else echo "$1"; fi
}
ARGS=""
# setup must come right before record: record.yaml starts from the Setup screen without a relaunch.
for s in home setup record settings; do
  if [ "$(left)" -lt "$MIN_LEFT" ]; then
    echo "::warning::B87 hierarchy step: ${BUDGET}s budget used up; screens from '$s' on skipped (report only)"
    break
  fi
  if timeout -k 20 "$(capped 180)" maestro test ".maestro/a11y/$s.yaml" --test-output-dir "$OUT_DIR/out-a11y" > "$OUT_DIR/a11y/$s-flow.log" 2>&1; then
    echo "a11y $s: screen reached"
  else
    echo "a11y $s: navigation flow failed or was cut by the budget (non-gating); dumping whatever is on screen. Last lines:"
    tail -n 5 "$OUT_DIR/a11y/$s-flow.log"
  fi
  if [ "$(left)" -lt 1 ]; then
    echo "::warning::B87 hierarchy step: ${BUDGET}s budget used up; no dump of '$s', screens from '$s' on skipped (report only)"
    break
  fi
  if timeout -k 20 "$(capped 90)" maestro hierarchy > "$OUT_DIR/a11y/$s.json" 2> "$OUT_DIR/a11y/$s.err"; then
    ARGS="$ARGS $s=$OUT_DIR/a11y/$s.json"
  else
    echo "::warning::B87: maestro hierarchy failed or was cut by the budget on '$s' (report only):"
    tail -n 5 "$OUT_DIR/a11y/$s.err"
  fi
done
echo "hierarchy step took $(( $(date +%s) - t0 ))s"
if [ -n "$ARGS" ]; then
  # Word splitting of ARGS is intended: one SCREEN=FILE argument per screen (no spaces in them or in A11Y_OUT).
  # shellcheck disable=SC2086
  python3 ../.github/scripts/unlabeled-clickables.py $ARGS || echo "::warning::unlabeled-clickables.py failed (report only)"
else
  echo "::warning::B87: no view hierarchy was dumped (report only)"
fi
exit 0
