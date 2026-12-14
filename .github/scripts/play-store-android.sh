#!/bin/sh
# Google Play screenshot drafts from the emulator with the store flow (11), a clean status bar (demo
# mode) and the system bars cropped so the shot is within Play's 2:1 aspect limit.
# Usage: play-store-android.sh [en|he]   (he: call while the system language is Hebrew)
# Copies them under e2e/play/ (artifact; previews printed by print-failure-shots.sh). Non-gating here:
# the frame-play job in promptly-ci.yml frames them (play-phone) and fails when a language has fewer
# than 2 shots or a size breaks Play's rules (scripts/store-screenshots/checkShots.js).
L="${1:-en}"
echo "--- Play store screenshots (11, $L)"
if [ "$L" = "he" ]; then
  TITLE="3 הרגלים לסרטונים טובים יותר"
  BODY="היי לכולם! היום אני רוצה לשתף שלושה הרגלים פשוטים ששינו את הדרך שבה אני מקליט סרטונים. ראשית, כתבו את התסריט לפני שלוחצים על הקלטה. שנית, קראו אותו בקול פעם אחת. ושלישית, שמרו על טייקים קצרים."
else
  TITLE="3 habits for better videos"
  BODY="Hey everyone! Today I want to share three simple habits that changed the way I record videos. First, write your script before you hit record. Second, read it out loud once. Third, keep your takes short and easy to fix."
fi
# Play accepts at most 2:1: render at 1080x2160 for these shots (the emulator is 1080x2400), so
# nothing has to be cropped. Spell-check underlines do not belong in a store screenshot either.
adb shell wm size 1080x2160 ; sleep 3
adb shell settings put secure spell_checker_enabled 0
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter >/dev/null
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941 >/dev/null
adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false >/dev/null
adb shell am broadcast -a com.android.systemui.demo -e command network -e wifi show -e level 4 >/dev/null
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false >/dev/null
maestro test -e LANG_TAG="play-$L" -e TITLE="$TITLE" -e BODY="$BODY" .maestro/11-store.yaml --test-output-dir e2e/out-play \
  || { echo "Play store flow: retrying once"; maestro test -e LANG_TAG="play-$L" -e TITLE="$TITLE" -e BODY="$BODY" .maestro/11-store.yaml --test-output-dir e2e/out-play; } \
  || {
    echo "Play store flow failed (non-gating)"
    # The en run on bd4c6fd failed twice in shared/launch.yaml (app not shown after a clear-state
    # launch) with nothing on screen to tell why: print what was in front and Maestro's failure shots.
    adb shell dumpsys window | grep -E "mCurrentFocus|mFocusedApp" | head -n 4
    sh ../.github/scripts/print-e2e-diagnostics.sh e2e/out-play
  }
adb shell am broadcast -a com.android.systemui.demo -e command exit >/dev/null
adb shell wm size reset ; adb shell settings put secure spell_checker_enabled 1 ; sleep 3
mkdir -p e2e/play
CONVERT=$(command -v magick || command -v convert || true)
find e2e/out-play screenshots -name "store-play-$L-*.png" 2>/dev/null | sort -u | while read -r f; do
  out="e2e/play/screenshot-$(basename "$f")"
  if [ -n "$CONVERT" ]; then
    # Play: the long side may be at most twice the short side. Keep the width, trim height evenly.
    W=$("$CONVERT" "$f" -format '%w' info:) ; H=$("$CONVERT" "$f" -format '%h' info:)
    MAX=$((W * 2))
    if [ "$H" -gt "$MAX" ]; then "$CONVERT" "$f" -gravity center -crop "${W}x${MAX}+0+0" +repage "$out"; else cp "$f" "$out"; fi
    echo "$out: $("$CONVERT" "$out" -format '%wx%h' info:)"
  else
    cp "$f" "$out"
  fi
done
exit 0
