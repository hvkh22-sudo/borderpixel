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
  echo "files (first 60, screenshots taken by flows omitted):"
  find "$DIR" -type f ! -path '*/takeScreenshot/*' | sort | head -n 60 | sed 's/^/  /'
  find "$DIR" -name '*.json' | sort | while read -r f; do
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
    rows.append(f"{status:10} {name} {detail} {err}".rstrip())
for r in rows[-25:]:
    print(r)
PY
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
