#!/bin/bash
# iOS simulator stress run (manual workflow promptly-ios-stress). Two parts:
#  1. the tap probe (.maestro/diag/ios-tap-probe.yaml) in three modes, counting taps that were
#     accepted but did not open Settings;
#  2. the gating core suite repeated SUITE_ROUNDS times, counting failures per flow.
# Prints per-flow details for every failure. Always exits 0: the printed tally is the result.
# Usage: ios-stress.sh <udid> <probe rounds per mode> <suite rounds>
UDID=$1; PROBE=${2:-20}; SUITE=${3:-3}
cd "$(dirname "$0")/../../promptly" || exit 0
mkdir -p e2e-stress probe
echo "=== part 1: tap probe, $PROBE rounds per mode"
for MODE in immediate delayed back; do
  start=$(date +%s)
  maestro --device "$UDID" test -e MODE=$MODE -e ROUNDS=$PROBE .maestro/diag/ios-tap-probe.yaml \
    --test-output-dir "e2e-stress/probe-$MODE" > "e2e-stress/probe-$MODE.log" 2>&1
  code=$?
  lost=$(find . -path '*probe*' -name "lost-$MODE-*.png" | wc -l | tr -d ' ')
  lost2=$(find . -path '*probe*' -name "lost2-$MODE-*.png" | wc -l | tr -d ' ')
  echo "probe $MODE: exit $code, lost first taps $lost/$PROBE, lost second taps $lost2, $(( $(date +%s) - start )) s"
  # Proof the probe ran as intended (artifacts are not readable from every environment): taps made,
  # Settings seen opening, and waits that ran out (WARNED) in Maestro's own step log.
  taps=$(grep -c 'Tap on id: home-settings\.\.\. COMPLETED' "e2e-stress/probe-$MODE.log")
  opened=$(grep -c 'Assert that.*appearance-system is visible\.\.\. COMPLETED' "e2e-stress/probe-$MODE.log")
  warned=$(grep -c 'Assert that.*appearance-system is visible\.\.\. WARNED' "e2e-stress/probe-$MODE.log")
  echo "  steps: $taps taps on Settings, $opened times Settings seen open, $warned waits for Settings ran out"
  [ "$code" != 0 ] && tail -n 25 "e2e-stress/probe-$MODE.log"
done
echo "=== part 2: core suite x $SUITE"
i=1
while [ "$i" -le "$SUITE" ]; do
  maestro --device "$UDID" test .maestro/ --exclude-tags camera,hebrew,tour,store,ios-flaky,selftest,new \
    --test-output-dir "e2e-stress/suite-$i" --debug-output "e2e-stress/suite-debug-$i" > "e2e-stress/suite-$i.log" 2>&1
  echo "suite round $i: exit $?"
  grep -E '^\[(Passed|Failed)\]|Flows (Passed|Failed)' "e2e-stress/suite-$i.log" | sed 's/^/  /'
  if grep -q '\[Failed\]' "e2e-stress/suite-$i.log"; then
    sh ../.github/scripts/print-e2e-diagnostics.sh "e2e-stress/suite-debug-$i" "e2e-stress/suite-$i" 2>/dev/null \
      | grep -v -E '^[A-Za-z0-9+/=]{200,}$' | head -n 150
  fi
  i=$((i + 1))
done
echo "=== tally"
grep -h -o -E '^\[Failed\] [^ ]+' e2e-stress/suite-*.log | sort | uniq -c || true
echo "(no line above = no core flow failed)"
# Per-flow table (passed / failed over all rounds) for the run summary.
TABLE=$(grep -h -o -E '^\[(Passed|Failed)\] [^ ]+' e2e-stress/suite-*.log | awk '
  { flow=$2; if ($1=="[Passed]") p[flow]++; else f[flow]++; seen[flow]=1 }
  END { for (k in seen) printf "| %s | %d | %d |\n", k, p[k]+0, f[k]+0 }' | sort)
echo "$TABLE"
if [ -n "$GITHUB_STEP_SUMMARY" ]; then
  { echo "### iOS core suite x $SUITE: per-flow tally"; echo; echo "| Flow | Passed | Failed |"; echo "|---|---|---|"; echo "$TABLE"; } >> "$GITHUB_STEP_SUMMARY"
fi
exit 0
