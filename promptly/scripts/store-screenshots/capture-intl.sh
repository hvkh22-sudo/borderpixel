#!/usr/bin/env bash
# B110: App Store screenshot drafts for the app's other UI languages (es, pt, fr, de, ar) on one
# simulator, with flow 11 (.maestro/11-store.yaml). The en and he sets are captured by the
# `screenshots` job of promptly-store-screenshots.yml, unchanged; this script runs in its
# `screenshots-intl` job, once for the iPhone and once for the iPad.
#
#   bash scripts/store-screenshots/capture-intl.sh iphone|ipad LANG...      (from promptly/)
#
# Needs the simulator app at ios/build/Build/Products/Release-iphonesimulator/Promptly.app.
# Per language: the simulator is set to that language (manifest-simulator.json sample_scripts:
# apple_languages, apple_locale) and rebooted, then flow 11 types that language's sample script.
# Files: store/store-<tag>-N-*.png, tag = LANG on the iPhone and ipad-LANG on the iPad.
# Exit 1 unless every language's set has 5 shots of an accepted Apple size (checkShots.js), so a
# missing or short set fails the job; previews are printed first so a partial set can be looked at.
set -u

DEVICE="${1:-}"
shift || true
case "$DEVICE" in
  iphone) PREFIX="" ; RULE=apple-iphone ;;
  ipad) PREFIX="ipad-" ; RULE=apple-ipad ;;
  *) echo "::error::usage: capture-intl.sh iphone|ipad LANG..."; exit 2 ;;
esac
[ "$#" -gt 0 ] || { echo "::error::capture-intl.sh: no languages given"; exit 2; }
for lang in "$@"; do
  case "$lang" in en | he | *[!a-z]* | '') echo "::error::capture-intl.sh: bad language '$lang' (en and he are captured by the screenshots job)"; exit 2 ;; esac
done

APP=ios/build/Build/Products/Release-iphonesimulator/Promptly.app
MANIFEST=scripts/store-screenshots/manifest-simulator.json
[ -d "$APP" ] || { echo "::error::$APP is missing"; exit 1; }

# sample LANG FIELD: one field of manifest-simulator.json sample_scripts (exit 1 when missing).
sample() {
  python3 -c '
import json, sys
m = json.load(open(sys.argv[1], encoding="utf-8"))
v = m.get("sample_scripts", {}).get(sys.argv[2], {}).get(sys.argv[3])
if not v:
    sys.exit("no sample_scripts.%s.%s in %s" % (sys.argv[2], sys.argv[3], sys.argv[1]))
print(v)' "$MANIFEST" "$1" "$2"
}
# Fail before any simulator work when a language has no sample script or locale.
for lang in "$@"; do
  for field in title body apple_languages apple_locale; do
    sample "$lang" "$field" >/dev/null || { echo "::error::manifest-simulator.json has no sample_scripts.$lang.$field"; exit 1; }
  done
done

# Maestro comes from ./.github/actions/setup-maestro in the screenshots-intl job (B102: pinned release
# zip, sha256 checked, cached; was curl | bash here). Still fail at once unless it is on PATH at the
# pinned version; bump on purpose, together with the action.
maestro --version 2>/dev/null | grep -qxF 2.13.0 || { echo "::error::Maestro is not 2.13.0 (run ./.github/actions/setup-maestro before this script)"; exit 1; }
# A freshly booted simulator (the iPad above all) can need minutes before the driver answers.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=300000

# Same device choice as the screenshots job: the largest iPhone (prefer a "Pro Max"), or the 13-inch iPad.
UDID=$(xcrun simctl list devices available -j | DEVICE="$DEVICE" python3 -c "
import json, os, sys
d = json.load(sys.stdin)['devices']
kind = 'iPhone' if os.environ['DEVICE'] == 'iphone' else 'iPad'
devs = [x for k, v in sorted(d.items(), reverse=True) if 'iOS' in k for x in v if x['name'].startswith(kind)]
if kind == 'iPhone':
    best = [x for x in devs if 'Pro Max' in x['name']] or [x for x in devs if 'Plus' in x['name']] or devs
else:
    best = [x for x in devs if '13-inch' in x['name']] or [x for x in devs if '12.9' in x['name']] or devs
print(best[0]['udid'] if best else '')")
[ -n "$UDID" ] || { echo "::error::No $DEVICE simulator available; the $* sets cannot be captured"; exit 1; }
xcrun simctl list devices | grep "$UDID"

status_bar() {
  if [ "$DEVICE" = iphone ]; then
    xcrun simctl status_bar "$UDID" override --time 9:41 --dataNetwork wifi --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
  else
    xcrun simctl status_bar "$UDID" override --time 9:41 --dataNetwork wifi --wifiBars 3 --batteryState charged --batteryLevel 100
  fi
}

xcrun simctl boot "$UDID" && xcrun simctl bootstatus "$UDID" -b
# The sample scripts are typed with the simulator's English keyboard. English autocorrection could
# replace Spanish, Portuguese, French or German words (the en set is English, and Hebrew is not
# corrected by it, so the screenshots job does not need this). Takes effect at the reboot below.
for key in KeyboardAutocorrection KeyboardPrediction KeyboardCheckSpelling; do
  xcrun simctl spawn "$UDID" defaults write com.apple.Preferences "$key" -bool NO
done
xcrun simctl install "$UDID" "$APP"
mkdir -p store

for lang in "$@"; do
  tag="${PREFIX}${lang}"
  TITLE=$(sample "$lang" title)
  BODY=$(sample "$lang" body)
  echo "=== $tag: $(sample "$lang" apple_languages) / $(sample "$lang" apple_locale)"
  xcrun simctl spawn "$UDID" defaults write NSGlobalDomain AppleLanguages -array "$(sample "$lang" apple_languages)" en
  xcrun simctl spawn "$UDID" defaults write NSGlobalDomain AppleLocale "$(sample "$lang" apple_locale)"
  xcrun simctl shutdown "$UDID" && xcrun simctl boot "$UDID" && xcrun simctl bootstatus "$UDID" -b
  status_bar
  # One retry, as in the screenshots job. A set that only the retry produced is flagged with a
  # warning; a set that failed twice is caught by the count check below.
  if ! maestro --device "$UDID" test -e LANG_TAG="$tag" -e TITLE="$TITLE" -e BODY="$BODY" .maestro/11-store.yaml --test-output-dir "store/out-$tag"; then
    echo "store flow $tag: retrying once"
    if maestro --device "$UDID" test -e LANG_TAG="$tag" -e TITLE="$TITLE" -e BODY="$BODY" .maestro/11-store.yaml --test-output-dir "store/out-$tag"; then
      echo "::warning::store flow $tag passed only on the retry"
    else
      echo "::error::store flow $tag failed twice"
    fi
  fi
done

find screenshots store -name 'store-*.png' -exec cp {} store/ \; 2>/dev/null || true
ls -la store/*.png 2>/dev/null || echo "::error::No store screenshots were produced"
for f in store/store-*.png; do
  [ -f "$f" ] || continue
  sips -s format jpeg -s formatOptions 45 -Z 700 "$f" --out "${f%.png}.preview.jpg" >/dev/null
  echo "=== SHOT-BEGIN ${f%.png}.preview.jpg"; base64 -i "${f%.png}.preview.jpg" | fold -w 76; echo "=== SHOT-END"
done

RC=0
for lang in "$@"; do
  tag="${PREFIX}${lang}"
  node scripts/store-screenshots/checkShots.js --dir store --prefix "store-$tag-" --rule "$RULE" --count 5 --label "$tag" || RC=1
done
exit $RC
