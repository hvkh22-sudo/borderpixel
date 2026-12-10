#!/bin/sh
# Runs the Hebrew / RTL flow (07) on the emulator with the system language set to Hebrew, then copies
# its screenshots under e2e/ so print-failure-shots.sh prints them. Non-gating.
echo "--- Hebrew / RTL (07)"
adb root >/dev/null 2>&1 ; sleep 3
# Runs before dark-android.sh: after its font-scale change the locale switch below no longer took effect.
set_locale() {
  adb shell "setprop persist.sys.locale $1; setprop ctl.restart zygote"
  sleep 20 ; adb wait-for-device
  until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 3; done
  sleep 10 ; adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
}
set_locale he-IL
echo "system locale: $(adb shell getprop persist.sys.locale)"
# The first launch after the zygote restart can be slow enough to miss launch.yaml's assert, leaving the
# launcher on screen: warm the app up once, and give the flow one retry.
adb shell monkey -p app.promptly.placeholder -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 ; sleep 15
mkdir -p e2e/he
if ! maestro test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e/out-he \
  && ! { echo "Hebrew flow: retrying once"; maestro test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e/out-he; }; then
  echo "Hebrew flow failed (non-gating); screen at failure:"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb shell cat /sdcard/ui.xml | grep -o -E 'text="[^"]+"' | head -40
  adb exec-out screencap -p > e2e/he/screenshot-he-failure.png
fi
find e2e/out-he screenshots -name '07-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e/he/screenshot-$(basename "$f")"; done
# Core flows that select only by testID, again in Hebrew. Non-gating, no retry, so a failure shows.
echo "--- Core flows in Hebrew (01, 06, 10, 15; non-gating)"
for f in 01-first-run 06-paywall 10-ai-hidden 15-settings-persist; do
  if maestro test .maestro/$f.yaml --test-output-dir e2e/out-he-core; then echo "Hebrew $f on Android: PASS"
  else echo "Hebrew $f on Android: FAIL (non-gating)"; adb exec-out screencap -p > "e2e/he/screenshot-he-$f-failure.png"; fi
done
# Safe-zone side (flow 19): the wide band must be on the physical right in Hebrew too. Screenshot only;
# compared with the English one taken after the switch back. Non-gating. With --test-output-dir,
# Maestro writes the screenshot under that folder (…/takeScreenshot/screenshots/), so both are searched.
if maestro test -e LANG_TAG=he .maestro/19-safe-zone.yaml --test-output-dir e2e/out-he-sz; then echo "safe-zone (he) on Android: screenshot taken"
else echo "safe-zone (he) on Android: FAIL (non-gating)"; adb exec-out screencap -p > e2e/he/screenshot-he-19-failure.png; fi
# Hebrew Play screenshots while the system language is still Hebrew.
sh ../.github/scripts/play-store-android.sh he
set_locale en-US
if maestro test -e LANG_TAG=en .maestro/19-safe-zone.yaml --test-output-dir e2e/out-en-sz; then echo "safe-zone (en) on Android: screenshot taken"
else echo "safe-zone (en) on Android: FAIL (non-gating)"; fi
echo "safe-zone screenshots found: $(find e2e/out-he-sz e2e/out-en-sz -name '19-safe-zone-*.png' 2>/dev/null | wc -l)"
# Named by the output folder (he/en), in case the file name kept the variable unexpanded.
for lang in he en; do
  f=$(find "e2e/out-$lang-sz" -name '19-safe-zone-*.png' 2>/dev/null | head -n 1)
  if [ -n "$f" ]; then cp "$f" "e2e/he/screenshot-19-safe-zone-$lang.png"; fi
done
exit 0
