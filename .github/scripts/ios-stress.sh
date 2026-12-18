#!/bin/bash
# iOS simulator stress run (workflow promptly-ios-stress). All parts report only:
#  0. two short report-only measures first, so a run that later hits the time budget still has them
#     (STRESS_EXTRAS, workflow input extras; default "startup", "startup a11y" runs both, "none" skips both):
#     startup  B104 iOS cold start, median of 5 launches to the app's first-render log line
#              (startup-ios.sh, at most about 3 min; INCONCLUSIVE when the app predates the marker);
#     a11y     B87-ios unlabeled clickables on Home, Setup, Record and Settings from `maestro
#              hierarchy` (a11y-hierarchy-ios.sh, capped at 8 min), then the app's data is cleared.
#              Off by default: on its first run (push run 50229916444) `maestro hierarchy` hung on Home
#              and was killed, the step used 641 s with no result, and the tap probe right after it
#              failed with no tap steps. Dispatch with extras 'startup a11y' to try it.
#              (at most 2 min) so part 1 starts from a fresh app as before;
#  1. the tap probe (.maestro/diag/ios-tap-probe.yaml, B109): Home's Settings button in three modes,
#     plus `create-blank` (create sheet -> editor) and `onboarding-start` (cleared data -> Home), each
#     counting taps that were accepted but did not open the expected screen, per time bucket, and
#     printing the lost-tap screenshots into the log;
#  2. flow 14 (deep links) repeated FLOW14_ROUNDS times (B62: 20 of 20 on run 49385497274 took it out
#     of ios-flaky, so it now gates in ios-e2e.sh's core run; it is also in part 3);
#  3. the gating core suite repeated SUITE_ROUNDS times, counting failures per flow.
# Prints per-flow details for every failure. Always exits 0: the printed tallies are the result.
# Each part appends its section to GITHUB_STEP_SUMMARY as soon as it ends, so a job that is stopped
# later (timeout, cancel) keeps the parts that finished. With STRESS_DEADLINE (epoch seconds; the
# workflow sets it well inside the job timeout) no new Maestro run starts after that time: the rest
# is skipped and the skip is printed and written to the summary.
# Usage: ios-stress.sh <udid> <probe rounds per mode and target> <suite rounds> [<flow 14 rounds>]
# Optional STRESS_PROBE_RUNS: space-separated target:mode pairs for part 1 (default all five).
# Optional STRESS_EXTRAS: the part 0 measures to run, space-separated (default "startup").
UDID=$1; PROBE=${2:-20}; SUITE=${3:-3}; FLOW14=${4:-20}
DEADLINE=${STRESS_DEADLINE:-}
cd "$(dirname "$0")/../../promptly" || exit 0
mkdir -p e2e-stress probe
over_budget() { [ -n "$DEADLINE" ] && [ "$(date +%s)" -ge "$DEADLINE" ]; }
summary() { if [ -n "$GITHUB_STEP_SUMMARY" ]; then cat >> "$GITHUB_STEP_SUMMARY"; else cat > /dev/null; fi; }

echo "=== part 0: report-only extras (B104 cold start, B87-ios unlabeled clickables)"
# Neither can change this script's exit code: each step script ends with `exit 0`, and a crash of one
# (any non-zero status) is printed here and the run goes on. Both bound their own time (see each script).
EXTRAS=${STRESS_EXTRAS:-startup}
echo "extras: $EXTRAS"
EXTRA_ROWS=""
set -f
for X in $EXTRAS; do
  case "$X" in
    none) continue ;;
    startup | a11y) ;;
    *) echo "unknown extra \"$X\" skipped"; continue ;;
  esac
  if over_budget; then
    echo "time budget (STRESS_DEADLINE) used up: skipped extra $X"
    continue
  fi
  start=$(date +%s)
  OUTF="e2e-stress/$X-ios.txt"
  if [ "$X" = startup ]; then
    STARTUP_OUT=e2e-stress sh ../.github/scripts/startup-ios.sh "$UDID" 2>&1 | tee "$OUTF"
  else
    A11Y_OUT=e2e-stress sh ../.github/scripts/a11y-hierarchy-ios.sh "$UDID" 2>&1 | tee "$OUTF"
  fi
  code=${PIPESTATUS[0]}
  [ "$code" = 0 ] || echo "::warning::extra $X ended with exit $code (report only; the stress run goes on)"
  if [ "$X" = a11y ]; then
    # a11y/setup.yaml leaves a test script behind: clear the app's data (capped at 120 s), so part 1
    # starts from a fresh app as it did before part 0 existed.
    sh ../.github/scripts/run-capped.sh 120 maestro --device "$UDID" test -e CLEAR_STATE=true .maestro/shared/launch.yaml \
      > e2e-stress/a11y-reset.log 2>&1 || echo "::warning::clearing the app data after the a11y walk failed (report only)"
  fi
  echo "extra $X: $(( $(date +%s) - start )) s"
  # The result lines for the run summary: the median, or the per-screen lines and the total.
  if [ "$X" = startup ]; then
    line=$(grep '^iOS cold start median: ' "$OUTF" | tail -n 1)
  else
    line=$(grep -E '^(home|setup|record-no-camera|settings): |^unlabeled clickables in total: ' "$OUTF" | awk 'NR > 1 { printf "; " } { printf "%s", $0 }')
  fi
  EXTRA_ROWS="$EXTRA_ROWS- ${line:-$X: no result (see the log)}
"
done
set +f
if [ -n "$EXTRA_ROWS" ]; then
  { echo "### Report-only extras (simulator)"; echo; printf '%s' "$EXTRA_ROWS"; echo; } | summary
fi

echo "=== part 1: tap probe, $PROBE rounds per mode and target"
# B109 asks for at least 1,500 immediate-mode taps before reading the rate (0.2 % would then show about
# 3 lost taps). A relaunch round took about 32 s in run 49214478742, so one run gives a few dozen; the
# PROBE-TALLY lines are meant to be summed over runs (see docs/testing/ios-tap-unchanged-b109.md).
# STRESS_PROBE_RUNS (workflow input probe_runs) picks the pairs, e.g. only the immediate ones for a
# run that just counts taps toward B109; anything outside the five known pairs is skipped.
RUNS=${STRESS_PROBE_RUNS:-settings:immediate settings:delayed settings:back create-blank:immediate onboarding-start:immediate}
echo "probe runs: $RUNS"
IMMEDIATE_TAPS=0
PROBE_ROWS=""
set -f
for RUN in $RUNS; do
  case "$RUN" in
    settings:immediate | settings:delayed | settings:back | create-blank:immediate | onboarding-start:immediate) ;;
    *) echo "unknown probe run \"$RUN\" skipped"; continue ;;
  esac
  TARGET=${RUN%%:*}; MODE=${RUN#*:}; tag="$MODE-$TARGET"
  if over_budget; then
    echo "time budget (STRESS_DEADLINE) used up: skipped probe $MODE $TARGET"
    PROBE_ROWS="$PROBE_ROWS| $MODE | $TARGET | - | - | skipped (time budget) | - |
"
    continue
  fi
  start=$(date +%s)
  maestro --device "$UDID" test -e MODE="$MODE" -e TARGET="$TARGET" -e ROUNDS="$PROBE" .maestro/diag/ios-tap-probe.yaml \
    --test-output-dir "e2e-stress/probe-$tag" > "e2e-stress/probe-$tag.log" 2>&1
  code=$?
  lost=$(find . -path '*probe*' -name "lost-$tag-*.png" | wc -l | tr -d ' ')
  lost2=$(find . -path '*probe*' -name "lost2-$tag-*.png" | wc -l | tr -d ' ')
  echo "probe $MODE $TARGET: exit $code, lost first taps $lost/$PROBE, lost second taps $lost2, $(( $(date +%s) - start )) s"
  # The flow names one screenshot after its counters when it finishes:
  # tally-<MODE>-<TARGET>-n<rounds>-pre<lost home-create>-t<4 buckets>-l<4 buckets>.png
  tally=$(find . -path '*probe*' -name "tally-$tag-n*.png" | head -n 1)
  if [ -n "$tally" ]; then
    t=$(basename "$tally" .png)
    rounds=$(echo "$t" | sed -E 's/.*-n([0-9]+)-pre.*/\1/')
    pre=$(echo "$t" | sed -E 's/.*-pre([0-9]+)-t.*/\1/')
    taps=$(echo "$t" | sed -E 's/.*-t([0-9_]+)-l.*/\1/')
    lostb=$(echo "$t" | sed -E 's/.*-l([0-9_]+)$/\1/')
    total=$(echo "$taps" | tr '_' '\n' | awk '{ s += $1 } END { print s + 0 }')
    lostsum=$(echo "$lostb" | tr '_' '\n' | awk '{ s += $1 } END { print s + 0 }')
    echo "PROBE-TALLY mode=$MODE target=$TARGET rounds=$rounds taps=$total lost=$lostsum home-create-lost=$pre"
    echo "  taps per bucket (source screen seen -> end of tap step; <3s 3-5s 5-10s >=10s): ${taps//_/ }"
    echo "  lost per bucket:                                                              ${lostb//_/ }"
    [ "$MODE" = immediate ] && IMMEDIATE_TAPS=$((IMMEDIATE_TAPS + total))
    PROBE_ROWS="$PROBE_ROWS| $MODE | $TARGET | $total | $lostsum | ${taps//_/ \/ } | ${lostb//_/ \/ } |
"
  else
    echo "PROBE-TALLY mode=$MODE target=$TARGET none (the probe did not finish; counts above are from the lost-tap files only)"
    PROBE_ROWS="$PROBE_ROWS| $MODE | $TARGET | - | $lost | did not finish | - |
"
  fi
  # Proof the probe ran as intended (artifacts are not readable from every environment): taps made,
  # the expected screen seen opening, and waits that ran out (WARNED) in Maestro's own step log.
  # Maestro lists a repeated command once, so these read 1 for a finished run.
  steps=$(grep -c 'Tap on id: .*\.\.\. COMPLETED' "e2e-stress/probe-$tag.log")
  opened=$(grep -c 'Assert that.* is visible\.\.\. COMPLETED' "e2e-stress/probe-$tag.log")
  warned=$(grep -c 'Assert that.* is visible\.\.\. WARNED' "e2e-stress/probe-$tag.log")
  echo "  steps: $steps tap steps, $opened waits that saw their screen, $warned waits that ran out"
  [ "$code" != 0 ] && tail -n 25 "e2e-stress/probe-$tag.log"
done
set +f
echo "immediate-mode taps in this run: $IMMEDIATE_TAPS (B109 wants at least 1,500 in total; sum PROBE-TALLY lines over runs)"
# B109: the lost-tap screenshots, readable from the log alone (at most 20; the counts above are complete).
echo "--- lost-tap screenshots (B109)"
for d in probe e2e-stress; do sh ../.github/scripts/print-failure-shots.sh "$d" 'lost*-*.png' 20; done
{
  echo "### Tap probe (B109): $IMMEDIATE_TAPS immediate-mode taps"; echo
  echo "| Mode | Target | Taps | Lost | Taps per bucket (<3 / 3-5 / 5-10 / >=10 s) | Lost per bucket |"; echo "|---|---|---|---|---|---|"
  printf '%s' "$PROBE_ROWS"; echo
} | summary

echo "=== part 2: flow 14 (deep links) x $FLOW14 (B62; report only, ios-e2e.sh is unchanged)"
F14_PASS=0
F14_DONE=0
i=1
while [ "$i" -le "$FLOW14" ]; do
  if over_budget; then echo "time budget (STRESS_DEADLINE) used up: skipped flow 14 rounds $i-$FLOW14"; break; fi
  F14_DONE=$i
  F14_START=$(date '+%Y-%m-%d %H:%M:%S')
  maestro --device "$UDID" test .maestro/14-deep-links.yaml \
    --test-output-dir "e2e-stress/flow14-$i" --debug-output "e2e-stress/flow14-debug-$i" > "e2e-stress/flow14-$i.log" 2>&1
  code=$?
  if [ "$code" = 0 ]; then F14_PASS=$((F14_PASS + 1)); echo "flow 14 round $i: PASS"
  else
    echo "flow 14 round $i: FAIL (exit $code)"
    tail -n 15 "e2e-stress/flow14-$i.log" | sed 's/^/  /'
    sh ../.github/scripts/print-e2e-diagnostics.sh "e2e-stress/flow14-debug-$i" "e2e-stress/flow14-$i" 2>/dev/null \
      | grep -v -E '^[A-Za-z0-9+/=]{200,}$' | head -n 150
    # B62 follow-up: what iOS and the app logged about the link during this round.
    sh ../.github/scripts/ios-link-log.sh "$UDID" "$F14_START"
  fi
  i=$((i + 1))
done
if [ "$F14_DONE" -lt "$FLOW14" ]; then
  echo "flow 14: $F14_PASS/$F14_DONE passed ($FLOW14 planned; time budget used up)"
  F14_HEAD="x $F14_DONE of $FLOW14 planned (time budget used up)"
else
  echo "flow 14: $F14_PASS/$FLOW14 passed"
  F14_HEAD="x $FLOW14"
fi
{ echo "### Flow 14 (deep links) $F14_HEAD: $F14_PASS passed (B62 needs 20/20)"; echo; } | summary

echo "=== part 3: core suite x $SUITE"
SUITE_DONE=0
i=1
while [ "$i" -le "$SUITE" ]; do
  if over_budget; then echo "time budget (STRESS_DEADLINE) used up: skipped suite rounds $i-$SUITE"; break; fi
  SUITE_DONE=$i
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
grep -h -o -E '^\[Failed\] [^ ]+' e2e-stress/suite-*.log 2>/dev/null | sort | uniq -c || true
echo "(no line above = no core flow failed)"
# Per-flow table (passed / failed over all rounds) for the run summary.
TABLE=$(grep -h -o -E '^\[(Passed|Failed)\] [^ ]+' e2e-stress/suite-*.log 2>/dev/null | awk '
  { flow=$2; if ($1=="[Passed]") p[flow]++; else f[flow]++; seen[flow]=1 }
  END { for (k in seen) printf "| %s | %d | %d |\n", k, p[k]+0, f[k]+0 }' | sort)
echo "$TABLE"
echo "flow 14: $F14_PASS/$F14_DONE"
# B62: how often iOS showed the link alert late (marker screenshots of open-link*.yaml and launch.yaml).
echo "late iOS link alerts: link asked again $(find e2e-stress -name 'link-rerequested*.png' 2>/dev/null | wc -l | tr -d ' ') time(s), stray alert cancelled $(find e2e-stress -name 'late-link-alert-cancelled*.png' 2>/dev/null | wc -l | tr -d ' ') time(s)"
SUITE_HEAD="x $SUITE"
[ "$SUITE_DONE" -lt "$SUITE" ] && SUITE_HEAD="x $SUITE_DONE of $SUITE planned (time budget used up)"
{
  echo "### iOS core suite $SUITE_HEAD: per-flow tally"; echo; echo "| Flow | Passed | Failed |"; echo "|---|---|---|"; echo "$TABLE"
} | summary
exit 0
