#!/bin/sh
# Runs the Hebrew / RTL flow (07) on the emulator with the system language set to Hebrew, then copies
# its screenshots under e2e/ so print-failure-shots.sh prints them. Always exits 0.
# B45: flow 07, the Hebrew core flows 01, 10 and 15, and the safe-zone flow 19 (he and en) are gating:
# their results go to e2e/gates/<name> (0 = pass) and android-e2e.sh folds them into the job's exit.
# Hebrew 06 stays reported only: its B48 steps have not run on CI yet. Evidence and run IDs:
# docs/plans/2026-12-13-e2e-gating-tally.md.
gate() { mkdir -p e2e/gates && echo "$2" > "e2e/gates/$1"; }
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
if maestro test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e/out-he; then H07=0
else
  echo "Hebrew flow: retrying once"
  # Same rule as the camera loop in android-e2e.sh: a gated flow that passes only on its retry is flagged.
  if maestro test .maestro/07-hebrew-rtl.yaml --test-output-dir e2e/out-he; then H07=0; echo "::warning::Hebrew flow 07 passed only on its retry"; else H07=1; fi
fi
if [ "$H07" != 0 ]; then
  echo "Hebrew flow failed (gating); screen at failure:"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb shell cat /sdcard/ui.xml | grep -o -E 'text="[^"]+"' | head -40
  adb exec-out screencap -p > e2e/he/screenshot-he-failure.png
  gate hebrew-07 1
else
  gate hebrew-07 0
fi
find e2e/out-he screenshots -name '07-*.png' 2>/dev/null | while read -r f; do cp "$f" "e2e/he/screenshot-$(basename "$f")"; done
# Core flows that select only by testID, again in Hebrew. No retry, so a failure shows.
echo "--- Core flows in Hebrew (01, 10, 15 gating; 06 non-gating)"
for f in 01-first-run 06-paywall 10-ai-hidden 15-settings-persist; do
  case $f in 06-paywall) KIND=non-gating ;; *) KIND=gating ;; esac
  if maestro test .maestro/$f.yaml --test-output-dir e2e/out-he-core; then RC=0; echo "Hebrew $f on Android: PASS"
  else RC=1; echo "Hebrew $f on Android: FAIL ($KIND)"; adb exec-out screencap -p > "e2e/he/screenshot-he-$f-failure.png"; fi
  [ "$KIND" = gating ] && gate "hebrew-$f" "$RC"
done
# Safe-zone side (flow 19): the wide band must be on the physical right in Hebrew too. Screenshot only;
# compared with the English one taken after the switch back. Gating (B45): the flow must reach the
# camera with the guide on in both languages; the side itself is judged from the screenshots. With --test-output-dir,
# Maestro writes the screenshot under that folder (…/takeScreenshot/screenshots/), so both are searched.
if maestro test -e LANG_TAG=he .maestro/19-safe-zone.yaml --test-output-dir e2e/out-he-sz; then echo "safe-zone (he) on Android: screenshot taken"; gate safe-zone-he 0
else echo "safe-zone (he) on Android: FAIL (gating)"; adb exec-out screencap -p > e2e/he/screenshot-he-19-failure.png; gate safe-zone-he 1
  sh ../.github/scripts/print-e2e-diagnostics.sh e2e/out-he-sz; fi
# Hebrew Play screenshots while the system language is still Hebrew.
sh ../.github/scripts/play-store-android.sh he
set_locale en-US
if maestro test -e LANG_TAG=en .maestro/19-safe-zone.yaml --test-output-dir e2e/out-en-sz; then echo "safe-zone (en) on Android: screenshot taken"; gate safe-zone-en 0
# e4bd194 (job 152096168141): the en run failed once on Setup (prepare-safe-zone not found while
# scrolling) with no screenshot; the failure shot and the failing steps are printed now.
else echo "safe-zone (en) on Android: FAIL (gating)"; adb exec-out screencap -p > e2e/he/screenshot-en-19-failure.png; gate safe-zone-en 1
  sh ../.github/scripts/print-e2e-diagnostics.sh e2e/out-en-sz; fi
echo "safe-zone screenshots found: $(find e2e/out-he-sz e2e/out-en-sz -name '19-safe-zone-*.png' 2>/dev/null | wc -l)"
# Named by the output folder (he/en), in case the file name kept the variable unexpanded.
for lang in he en; do
  f=$(find "e2e/out-$lang-sz" -name '19-safe-zone-*.png' 2>/dev/null | head -n 1)
  if [ -n "$f" ]; then cp "$f" "e2e/he/screenshot-19-safe-zone-$lang.png"; fi
done
exit 0
