#!/bin/sh
# Prints, for every FAILED Maestro flow, what is needed to tell an app bug from a test or
# infrastructure problem without downloading artifacts (artifact storage is not reachable from every
# environment): the last commands Maestro ran and its failure screenshot (as a small JPEG, base64).
# Usage: print-e2e-diagnostics.sh <maestro --debug-output dir>
DIR="$1"
[ -d "$DIR" ] || { echo "--- no Maestro debug output in $DIR"; exit 0; }
CONVERT=$(command -v magick || command -v convert || true)
echo "--- Maestro failure details ($DIR)"
find "$DIR" -name 'commands-*.json' | sort | while read -r f; do
  # A flow's commands file lists each command with its status; print the failed flows only.
  if grep -q '"FAILED"' "$f"; then
    echo "=== FLOW-FAILED $(basename "$f")"
    python3 - "$f" <<'PY' || true
import json, sys
cmds = json.load(open(sys.argv[1]))
rows = []
for c in cmds:
    meta = c.get("metadata", {})
    status = meta.get("status", "?")
    cmd = c.get("command", {})
    name = next(iter(cmd.keys()), "?") if isinstance(cmd, dict) else "?"
    detail = json.dumps(cmd.get(name, {}), ensure_ascii=False)[:160] if isinstance(cmd, dict) else ""
    err = (meta.get("error") or {}).get("message", "") if isinstance(meta.get("error"), dict) else ""
    rows.append(f"{status:10} {name} {detail} {err}".rstrip())
for r in rows[-25:]:
    print(r)
PY
  fi
done
find "$DIR" -name 'screenshot-❌*.png' | sort | head -n 12 | while read -r f; do
  if [ -n "$CONVERT" ]; then "$CONVERT" "$f" -resize 360x -quality 60 /tmp/fail.jpg
  elif command -v sips >/dev/null 2>&1; then sips -s format jpeg -s formatOptions 50 -Z 800 "$f" --out /tmp/fail.jpg >/dev/null
  else cp "$f" /tmp/fail.jpg; fi
  echo "=== SHOT-BEGIN $f"
  base64 < /tmp/fail.jpg | tr -d '\n'
  echo
  echo "=== SHOT-END"
done
exit 0
