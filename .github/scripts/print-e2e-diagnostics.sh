#!/bin/sh
# Prints, for every FAILED Maestro flow, what is needed to tell an app bug from a test or
# infrastructure problem without downloading artifacts (artifact storage is not reachable from every
# environment): the last commands Maestro ran and its failure screenshot (as a small JPEG, base64).
# Usage: print-e2e-diagnostics.sh [--timings-only] <dir> [<dir> ...]
# --timings-only: print only the SLOW-TAP and NEAR-TIMEOUT lines (for flows that passed; no headers,
# no failure details, no screenshots).
# Pass every place Maestro may have written to (--debug-output, --test-output-dir, ~/.maestro/tests):
# where the commands file and the automatic failure screenshot land differs between Maestro versions
# and platforms, so this searches all of them and lists what it found.
CONVERT=$(command -v magick || command -v convert || true)
TIMINGS_ONLY=0
if [ "$1" = "--timings-only" ]; then TIMINGS_ONLY=1; shift; fi
for DIR in "$@"; do
  if [ "$TIMINGS_ONLY" = 1 ]; then [ -d "$DIR" ] || continue
  else
    [ -d "$DIR" ] || { echo "--- no Maestro output in $DIR"; continue; }
    echo "--- Maestro failure details ($DIR)"
    # File names only (no contents), so the next failure shows where Maestro put things.
    echo "files (first 12, screenshots taken by flows omitted):"
    find "$DIR" -type f ! -path '*/takeScreenshot/*' | sort | head -n 12 | sed 's/^/  /'
    # No commands file: Maestro stopped before the flow's first command (its on-device driver exited
    # right after start, B54 on 2bda024), so only its own log says why. Print the end of it.
    if [ -z "$(find "$DIR" -name 'commands*.json' | head -n 1)" ]; then
      find "$DIR" -name 'maestro.log' | sort | head -n 1 | while read -r f; do
        echo "=== no commands file: last 40 lines of $f"
        tail -n 40 "$f"
      done
    fi
  fi
  find "$DIR" -name 'commands*.json' | sort | while read -r f; do
    # B109: flag every tap step that took more than 10 s, in passed flows too (report only). Both tap
    # steps over 60 s seen in CI were lost taps, and a stall shows up here next to the failure.
    # NEAR-TIMEOUT: a non-optional step with its own timeout (a wait or a scroll) that used half of
    # it or more, also in passed flows. This is the measured data a timeout change needs (flow 19's
    # scroll took 19.1 s of 20 s in a pass before it failed at 20 s).
    python3 - "$f" <<'PY' || true
import json, sys
try:
    cmds = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
if not isinstance(cmds, list):
    sys.exit(0)
for i, c in enumerate(cmds):
    if not isinstance(c, dict):
        continue
    cmd = c.get("command") or {}
    meta = c.get("metadata") or {}
    if not isinstance(cmd, dict) or not cmd or not isinstance(meta, dict):
        continue
    name = next(iter(cmd.keys()))
    dur = meta.get("duration")
    if not isinstance(dur, (int, float)):
        continue
    args = cmd.get(name, {})
    detail = json.dumps(args, ensure_ascii=False)[:120]
    if "tap" in name.lower() and dur > 10000:
        print(f"=== SLOW-TAP {dur / 1000:.1f}s (over 10 s) step {i + 1} {meta.get('status', '?')} {name} {detail} in {sys.argv[1]}")
    if not isinstance(args, dict) or args.get("optional") is True:
        continue
    try:
        limit = int(str(args.get("timeout")))
    except ValueError:
        continue
    if limit > 0 and dur >= limit / 2:
        print(f"=== NEAR-TIMEOUT {dur / 1000:.1f}s of {limit / 1000:g}s ({100 * dur / limit:.0f}%) step {i + 1} {meta.get('status', '?')} {name} {detail} in {sys.argv[1]}")
PY
    # A flow's commands file lists each command with its status; print the failed flows only.
    if [ "$TIMINGS_ONLY" = 0 ] && grep -q '"FAILED"' "$f"; then
      echo "=== FLOW-FAILED $f"
      python3 - "$f" <<'PY' || true
import datetime, json, sys
try:
    cmds = json.load(open(sys.argv[1]))
except Exception as e:
    print(f"(not readable as JSON: {e})")
    sys.exit(0)
if not isinstance(cmds, list):
    print("(not a command list)")
    sys.exit(0)
rows = []
for c in cmds:
    meta = c.get("metadata", {}) if isinstance(c, dict) else {}
    status = meta.get("status", "?")
    cmd = c.get("command", {}) if isinstance(c, dict) else {}
    name = next(iter(cmd.keys()), "?") if isinstance(cmd, dict) and cmd else "?"
    detail = json.dumps(cmd.get(name, {}), ensure_ascii=False)[:160] if isinstance(cmd, dict) and cmd else ""
    err = meta.get("error")
    err = err.get("message", "") if isinstance(err, dict) else (str(err) if err else "")
    # Step duration (ms), when Maestro records one: shows whether a wait ran out at its limit.
    ms = meta.get("duration")
    dur = f"{ms / 1000:5.1f}s" if isinstance(ms, (int, float)) else "     -"
    # Absolute UTC start-end of the step (metadata.timestamp, epoch ms), so a failure lines up with
    # system log times such as ios-link-log.sh's UIOpenURLAction lines (B62); "n/a" when not recorded.
    ts = meta.get("timestamp")
    if isinstance(ts, (int, float)) and ts > 0:
        start = datetime.datetime.fromtimestamp(ts / 1000, datetime.timezone.utc)
        end = start + datetime.timedelta(milliseconds=ms) if isinstance(ms, (int, float)) else None
        when = start.strftime("%H:%M:%S.%f")[:-3] + "-" + (end.strftime("%H:%M:%S.%f")[:-3] if end else "?")
    else:
        when = "n/a"
    rows.append(f"{status:10} {dur} {when} {name} {detail} {err}".rstrip())
for r in rows[-25:]:
    print(r)
PY
      # Maestro 2.x keeps, per flow, a screenshot and a view hierarchy of the steps that warned or
      # failed (screenshots/step-NNN-*.png, screen-hierarchy/step-NNN-*.json); the last one is the failure.
      FLOWDIR=$(dirname "$f")
      H=$(find "$FLOWDIR" -path '*screen-hierarchy*' -name 'step-*.json' | sort | tail -n 1)
      if [ -n "$H" ]; then
        echo "--- last view hierarchy: $H (ids and texts on screen)"
        python3 - "$H" <<'PY' || true
import json, sys
try:
    root = json.load(open(sys.argv[1]))
except Exception as e:
    print(f"(not readable: {e})"); sys.exit(0)
seen, out = set(), []
def walk(n):
    if not isinstance(n, dict):
        return
    a = n.get("attributes", {}) or {}
    rid = a.get("resource-id") or ""
    txt = (a.get("text") or a.get("accessibilityText") or "").replace("\n", " ")[:60]
    if rid or txt:
        line = f"{rid:28} {txt}".rstrip()
        if line not in seen:
            seen.add(line); out.append(line)
    for c in n.get("children", []) or []:
        walk(c)
walk(root)
for line in out[:70]:
    print("  " + line)
PY
      fi
      S=$(find "$FLOWDIR" -path '*screenshots*' -name 'step-*.png' | sort | tail -n 1)
      if [ -n "$S" ]; then
        if [ -n "$CONVERT" ]; then "$CONVERT" "$S" -resize 360x -quality 60 /tmp/fail.jpg
        elif command -v sips >/dev/null 2>&1; then sips -s format jpeg -s formatOptions 50 -Z 800 "$S" --out /tmp/fail.jpg >/dev/null
        else cp "$S" /tmp/fail.jpg; fi
        echo "=== SHOT-BEGIN $S"
        base64 < /tmp/fail.jpg | tr -d '\n'
        echo
        echo "=== SHOT-END"
      fi
    fi
  done
  # Maestro's automatic failure screenshot: "screenshot-❌-<time>-(<flow>).png" in the versions seen
  # so far; also accept any name with "fail" in it.
  [ "$TIMINGS_ONLY" = 1 ] && continue
  find "$DIR" -type f -name '*.png' \( -name '*❌*' -o -iname '*fail*' \) ! -path '*/takeScreenshot/*' | sort | head -n 12 | while read -r f; do
    if [ -n "$CONVERT" ]; then "$CONVERT" "$f" -resize 360x -quality 60 /tmp/fail.jpg
    elif command -v sips >/dev/null 2>&1; then sips -s format jpeg -s formatOptions 50 -Z 800 "$f" --out /tmp/fail.jpg >/dev/null
    else cp "$f" /tmp/fail.jpg; fi
    echo "=== SHOT-BEGIN $f"
    base64 < /tmp/fail.jpg | tr -d '\n'
    echo
    echo "=== SHOT-END"
  done
done
exit 0
