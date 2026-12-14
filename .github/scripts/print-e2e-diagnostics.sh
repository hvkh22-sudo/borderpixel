#!/bin/sh
# Prints, for every FAILED Maestro flow, what is needed to tell an app bug from a test or
# infrastructure problem without downloading artifacts (artifact storage is not reachable from every
# environment): the last commands Maestro ran and its failure screenshot (as a small JPEG, base64).
# Usage: print-e2e-diagnostics.sh <dir> [<dir> ...]
# Pass every place Maestro may have written to (--debug-output, --test-output-dir, ~/.maestro/tests):
# where the commands file and the automatic failure screenshot land differs between Maestro versions
# and platforms, so this searches all of them and lists what it found.
CONVERT=$(command -v magick || command -v convert || true)
for DIR in "$@"; do
  [ -d "$DIR" ] || { echo "--- no Maestro output in $DIR"; continue; }
  echo "--- Maestro failure details ($DIR)"
  # File names only (no contents), so the next failure shows where Maestro put things.
  echo "files (first 12, screenshots taken by flows omitted):"
  find "$DIR" -type f ! -path '*/takeScreenshot/*' | sort | head -n 12 | sed 's/^/  /'
  find "$DIR" -name 'commands*.json' | sort | while read -r f; do
    # B109: flag every tap step that took more than 10 s, in passed flows too (report only). Both tap
    # steps over 60 s seen in CI were lost taps, and a stall shows up here next to the failure.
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
    if "tap" not in name.lower() or not isinstance(dur, (int, float)) or dur <= 10000:
        continue
    detail = json.dumps(cmd.get(name, {}), ensure_ascii=False)[:120]
    print(f"=== SLOW-TAP {dur / 1000:.1f}s (over 10 s) step {i + 1} {meta.get('status', '?')} {name} {detail} in {sys.argv[1]}")
PY
    # A flow's commands file lists each command with its status; print the failed flows only.
    if grep -q '"FAILED"' "$f"; then
      echo "=== FLOW-FAILED $f"
      python3 - "$f" <<'PY' || true
import json, sys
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
    dur = meta.get("duration")
    dur = f"{dur / 1000:5.1f}s" if isinstance(dur, (int, float)) else "     -"
    rows.append(f"{status:10} {dur} {name} {detail} {err}".rstrip())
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
