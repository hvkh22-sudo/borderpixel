# Promptly end-to-end flows (Maestro)

Automated walk-throughs of the core journeys. They tap through the app and save screenshots;
a person watches and judges what automation cannot (overlay absent from the exported video,
audio/lip sync, Voice Follow quality, caption accuracy, Hebrew layout) using
`docs/testing/founder-checklist-he.md`.

**Status: runs in CI** on pushes that change `promptly/` (`.github/workflows/promptly-ci.yml`, jobs `android-e2e` on an API 34
emulator and `ios-e2e` on an iPhone simulator, steps in `.github/scripts/`). Physical phones are not in
CI: on an Android phone run the flows by hand as below; Maestro does **not** drive physical iPhones
("Physical iOS devices are not yet supported", Maestro README), so on an iPhone follow the same steps
by hand using the flow files and `docs/testing/device-poc-runbook.md` as the script.

## What runs where (read first)

"Core run" is the whole-folder run (`maestro test .maestro/ --exclude-tags ...`): its exit code fails
the job. "Gate" means a separate step whose result is folded into the job's exit (B45); "reported"
means the result is printed but never fails the job. Which groups gate, and the run IDs behind each
promotion: `docs/plans/2026-12-13-e2e-gating-tally.md`. A Jest test
(`src/__tests__/maestroCiCoverage.test.ts`) fails when a top-level flow has no CI path, or when a CI
folder run would not run all its flows in `config.yaml`'s `flowsOrder` order. Maestro runs in sequence
only the longest prefix of `flowsOrder` that the run selected, and refuses a run that selects listed
flows but not the first one; so the iOS core flows come first, then 14, then the
camera flows, and flows tagged `new` are not listed.

| Flow | Android emulator (`android-e2e`) | iOS simulator (`ios-e2e`) | CI step |
|---|---|---|---|
| 01 first run | core run; in Hebrew: gate | core run; in Hebrew: gate | `android-e2e.sh`, `ios-e2e.sh`; Hebrew: `hebrew-android.sh`, `ios-e2e.sh` |
| 02 scripts | core run | core run | `android-e2e.sh`, `ios-e2e.sh` |
| 03 record | camera loop: gate | not run (no camera) | `android-e2e.sh` (camera loop, one retry) |
| 04 captions | camera loop: gate | not run (no camera) | `android-e2e.sh` (camera loop, one retry) |
| 05 export | camera loop: reported | not run (no camera) | `android-e2e.sh` (camera loop, one retry) |
| 06 paywall | core run; in Hebrew: reported | core run; in Hebrew: reported | `android-e2e.sh`, `ios-e2e.sh`; Hebrew as for 01 |
| 01 first-run checklist (tag `new`) | new-flows step: gate (`new-flows`, since 2026-12-15) | new-flows step: gate (`new-flows`, since 2026-12-16, read per flow from JUnit) | `--include-tags new` in both scripts |
| 02 editor undo/redo (tag `new`) | new-flows step: gate (`new-flows`, since 2026-12-15) | new-flows step: gate (`new-flows`, since 2026-12-16, read per flow from JUnit) | `--include-tags new` in both scripts |
| 06 paywall links (tag `new`) | new-flows step: gate (`new-flows`, since 2026-12-15) | new-flows step: reported (the one flow `junit-gate.py` leaves non-gating: its Terms step, Safari's time, was slow in 4 of 5 runs: up to 13.3 s of a 15 s wait, a 17.8 s tap) | `--include-tags new` in both scripts |
| 07 Hebrew | gate (one retry) | reported (one retry) | `hebrew-android.sh`, `ios-e2e.sh` |
| 08 tour (tag `tour`) | dark and large-text tours (font scale 1.3 and 2.0): reported | dark, large-text and iPad tours: reported | `dark-android.sh`, `ios-e2e.sh` |
| 09 settings, privacy | core run | core run | `android-e2e.sh`, `ios-e2e.sh` |
| 10 AI hidden | core run; in Hebrew: gate | core run; in Hebrew: gate | as for 01 |
| 11 store (tag `store`) | Play screenshots, en and he: reported (framed and checked by job `frame-play`) | App Store screenshots: workflow `promptly-store-screenshots.yml` | `play-store-android.sh` |
| 12 help | core run | core run | `android-e2e.sh`, `ios-e2e.sh` |
| 12 licenses, diagnostics link, copy and paste (tag `new`) | new-flows step: gate (`new-flows`, since 2026-12-15) | new-flows step: gate (`new-flows`, since 2026-12-16, read per flow from JUnit) | `--include-tags new` in both scripts |
| 13 prepare, takes | core run | core run | `android-e2e.sh`, `ios-e2e.sh` |
| 13 retake, delete, Voice Follow mode (tags `new`, `camera`) | new-flows step: gate (`new-flows`, since 2026-12-15; records with the emulator camera) | new-flows step: gate (`new-flows`, since 2026-12-16; camera-unavailable notice) | `--include-tags new` in both scripts |
| 14 deep links | core run | core run (since B62; was tag `ios-flaky`) | `android-e2e.sh`, `ios-e2e.sh` |
| 14 deep links, not found (tag `new`) | new-flows step: gate (`new-flows`, since 2026-12-15) | new-flows step: gate (`new-flows`, since 2026-12-16, read per flow from JUnit) | `--include-tags new` in both scripts |
| 15 settings persist | core run; in Hebrew: gate | core run; in Hebrew: gate | as for 01 |
| 16 media self-test (tag `selftest`) | gate (flow, app report, host check) | flow exit: gate; report and host check reported | `selftest-android.sh`, `selftest-ios.sh` |
| 17 templates, marks | core run | core run | `android-e2e.sh`, `ios-e2e.sh` |
| 18 best take (tag `camera`) | camera loop: gate | not run (no camera) | `android-e2e.sh` (camera loop) |
| 19 safe zone (tags `camera`, `hebrew`) | he and en: gate (screenshot judged by a person) | not run (no camera) | `hebrew-android.sh` |
| 20 iPad (tag `ipad`) | not run | iPad simulator, portrait and landscape: reported | `ios-e2e.sh` (outside `config.yaml`'s globs; needs `ORIENT`) |

Each e2e script ends with a per-flow table in the job summary (`.github/scripts/e2e-summary.py`, B63,
report only): Maestro's JUnit output of each run, the B45 gate files, and a `::warning::` when a tour
folder holds fewer screenshots than `08-tour.yaml` takes. On Android, `safe-zone-side.py` (B70, report
only) checks that flow 19's screenshots show the wide band on the physical right (row-by-row step at the
band's inner edge; tested on the job 151409784803 shots and their mirror in
`src/__tests__/maestroSafeZoneCheck.test.ts`). Also on Android, `a11y-hierarchy-android.sh` (B87, report
only) walks Home, Setup, the record screen and Settings with the flows in `a11y/`, dumps each screen
with `maestro hierarchy` and lists clickables without an accessibility label (`unlabeled-clickables.py`,
one `::warning::` each).

### Voice Follow mode (`mode-voice`) on the CI devices (B69)

Setup shows `mode-voice` only where the app offers Voice Follow. What the CI logs show (facts only;
whether recognition then works on these devices is not tested):

| Device | `mode-voice` on Setup | Evidence |
|---|---|---|
| Android emulator (API 34, `android-e2e`) | found | run 49214478754, job 151409784803: flow 11 (Play shots, `play-store-android.sh`) logged `Scrolling DOWN until id: mode-voice is visible ... COMPLETED` at 05:35:59 (en) and 05:43:31 (he) |
| iPhone 17 Pro Max simulator, iOS 26.5 (`promptly-store-screenshots`) | found | run 49214478727, job 151418393151: flow 11 logged the same `... COMPLETED` line at 05:40:26 and 05:49:31 |
| iPad Pro 13-inch (M5) simulator, iOS 26.5 (`ios-e2e`, flow 20) | found | run 49214478754, job 151417782277: the same `... COMPLETED` line at 06:44:03; the landscape failure hierarchy at 06:50:59 lists `mode-voice radio button` |
| iPhone 17 Pro simulator, iOS 26.5 (`ios-e2e`) | not shown in the log | flow 13-take-retake-delete passed there (job 151417782277), but the new-flows step prints only the result, so whether its `mode-voice` branch ran is not visible |

In the same Android job, flow 13-take-retake-delete failed with `Element not found: take-retake`: the
Retake and Delete buttons start below the fold on the take screen. The flow now scrolls to them first
(wave 7); its first CI result after that is still to come.

Flows in `extra/`, `offline/` and `upgrade/` are not top-level flows: `android-e2e-extra.sh` (job
`android-e2e-extra`) and `upgrade-android.sh` / `offline-android.sh` (workflow `promptly-upgrade.yml`)
run them, all non-gating.

## Files

```
.maestro/
  config.yaml              # which flows run (globs 0*, 1*), flowsOrder (core flows, then camera; `new` flows unlisted), tags excluded from a full run
  01-first-run.yaml        # CLEARS APP DATA. onboarding → Home → sample script → setup
  02-script-crud.yaml      # type a script, rename via title, search, folder create/move, delete + undo, cleanup
  03-record-timed.yaml     # camera + permissions, 3 s countdown, ~8 s take, stop, take preview
  04-captions.yaml         # new take → Generate captions → wait → Save (tolerates "unsupported"/errors)
  05-export.yaml           # new take → Save to Photos → Share sheet opened and dismissed
  06-paywall.yaml          # Settings → Subscription → paywall → Restore → Close (never buys)
  07-hebrew-rtl.yaml       # CLEARS APP DATA. Hebrew screenshots; phone must already be in Hebrew
  08-tour.yaml             # (tag tour) screenshot tour of every main screen
  09-settings-privacy.yaml # Settings → Privacy screen content
  10-ai-hidden.yaml        # without the AI service no AI entry point is shown
  11-store.yaml            # (tag store) App Store screenshots, run by promptly-store-screenshots
  12-help.yaml             # Settings → Help: FAQ and support contact
  13-prepare-takes.yaml    # Takes list (empty state), setup screen modes and presets, no camera
  14-deep-links.yaml       # stale links to a deleted take / script: not-found state, Back goes home
  15-settings-persist.yaml # a setting changed in Settings survives an app restart
  16-media-selftest.yaml   # Diagnostics › media self-test (burn-in, mux, audio timing); gating on Android CI, flow exit gating on iOS (B45)
  17-templates-marks.yaml  # template → editor blanks + fit meter, pause mark button (gating since 2026-12-09)
  18-best-take.yaml        # (camera, Android CI, gating since B45) best take + note survive a restart
  19-safe-zone.yaml        # (camera, Android CI, gating since B45) safe-zone guide screenshot in Hebrew and English: wide band on the right
  20-ipad.yaml             # (ipad, iPad simulator, gating since 2026-12-15 as ipad-flow20) store path, record entry, paywall; ORIENT=PORTRAIT|LANDSCAPE_LEFT
  06-paywall-links.yaml    # (new; gating on Android in new-flows, reported on iOS) Terms and Privacy links leave the app and come back to the paywall
  01-first-run-checklist.yaml # (new, non-gating; CLEARS APP DATA) Home checklist, Hide, stays hidden after a restart
  02-editor-undo-redo.yaml # (new, non-gating) type, erase, undo, redo, word count; Create › Blank › Back leaves no "Untitled script" (B100)
  12-licenses-diagnostics.yaml # (new, non-gating) licenses screen; diagnostics link locked until the gesture; Copy report → editor Paste
  13-take-retake-delete.yaml # (new, camera; gate on Android since 2026-12-15, reported on iOS) Android: record, retake, delete; iOS: camera-unavailable notice; mode-voice when shown
  14-deep-links-not-found.yaml # (new, non-gating) stale take, captions, editor and record links; unknown path → +not-found
  shared/                  # helpers used with runFlow (launch, onboarding, dialogs, back, leave-editor, record, open-link / open-link-id)
  extra/                   # NEW, non-gating Android checks run by .github/scripts/android-e2e-extra.sh: permissions refused (B51),
                           # backup round-trip (B53), killed mid-recording (B54), overlay absent from the file (B55), file-picker import (B56)
  fixtures/                # files the extra/ import flows pick (pushed to /sdcard/Download by the script)
  a11y/                    # B87, report only: navigation to Home, Setup, record screen, Settings for the
                           # `maestro hierarchy` dumps of .github/scripts/a11y-hierarchy-android.sh (Android CI)
```

Which groups gate CI, and the run IDs behind each promotion: `docs/plans/2026-12-13-e2e-gating-tally.md`.

Elements are found by `testID` (Maestro `id:`), never by English text, except: the folder-delete
alert's "Delete" button (02), the dev launcher, and OS dialogs. A jest test
(`src/__tests__/maestroTestIds.test.ts`) fails if a flow references a testID that no longer
exists in `src/`. The id `maestro-wait-never-present` is deliberate: an optional wait on it is
used as a pause.

## One-time setup (computer)

1. Install Java 17+ and Maestro: `curl -fsSL "https://get.maestro.mobile.dev" | bash`, then
   `maestro --version`.
2. Android phone: enable Developer options → USB debugging, connect by USB, accept the prompt,
   check `adb devices` lists it.
3. Install the **development build** of Promptly on the phone (see
   `docs/testing/device-poc-runbook.md` §2). The app id is the placeholder
   `app.promptly.placeholder` (same on iOS and Android). If it changes in `app.json`, update
   `appId:` in every `.yaml` file here.

## Each run

1. Start Metro for the dev client (phone and computer on the same Wi-Fi):
   ```bash
   cd promptly
   npx expo start --dev-client
   ```
   Leave it running. Open the app on the phone once by hand and confirm it loads the JS bundle.
2. In a second terminal, from `promptly/`:
   ```bash
   maestro test .maestro/                                  # flowsOrder in that order, then the `new` flows
   maestro test .maestro/03-record-timed.yaml              # one flow
   maestro test .maestro/07-hebrew-rtl.yaml                # Hebrew (phone set to Hebrew first)
   ```
   With a development build pass `-e DEV_CLIENT=true` (`maestro test -e DEV_CLIENT=true .maestro/`):
   `shared/launch.yaml` then always taps through the dev launcher. Without it, launch first waits up to
   15 s for the app's own first screen and skips the dev-launcher taps when it appears (a release build,
   as on CI, B59); a dev build still works, it only waits those 15 s per launch. 12 also expects a
   release build unless `DEV_CLIENT=true` (a dev build opens the diagnostics link without the gesture).
   If the dev launcher does not find Metro on its own, pass the Metro URL (URL-encoded):
   ```bash
   maestro test -e METRO_URL=http%3A%2F%2F192.168.1.20%3A8081 .maestro/
   ```
   With several devices connected add `--device <id>` (from `adb devices`).
3. Screenshots are written under `screenshots/` relative to where Maestro runs
   (`promptly/screenshots/`; the folder is git-ignored). Maestro also prints a debug folder
   (`~/.maestro/tests/<date>/`) with logs and a screenshot of any failure.
   To keep a video of the screen, use the phone's own screen recorder (do not use
   `maestro record`: by default it renders the video on Maestro's servers).

Notes:
- 01 and 07 wipe Promptly's data on the phone (`clearState`). Scripts and takes inside the app
  are lost; videos already saved to Photos/Gallery are not touched.
- `launchApp` grants all permissions up front (`permissions: all: allow`), so OS dialogs
  normally do not appear. `shared/allow-system-dialogs.yaml` taps them away with
  `optional: true` steps if they do (Android permission controller ids, iOS "Allow"/"OK").
  To test the dialogs themselves, deny or reset permissions in system settings first.
- 03/04/05 each record their own ~8 s take. Read the on-screen text aloud while it records,
  otherwise 04 ends on "We didn’t hear any speech in this take" (screenshot taken, flow still passes).
- 05 saves a real video into Photos/Gallery each run.
- 06 taps Restore only. If the OS asks to sign in to the store it taps Cancel/Not Now.
- iOS back navigation (`shared/go-back.yaml`) taps "Back" or edge-swipes from the left; in a
  Hebrew (RTL) UI on the simulator this may need a manual back tap.

## Hebrew (07)

Maestro has no in-flow locale command; the locale is a device setting
(`maestro start-device --platform ios|android --device-locale he_IL` for simulators/emulators).
On a physical Android phone either switch the phone language to Hebrew, or on Android 13+ try
(unverified for this app, which declares no Android per-app locale list):
```bash
adb shell cmd locale set-app-locales app.promptly.placeholder --locales he-IL
```
Then force-stop and reopen Promptly so the layout flips to right-to-left. Switch back afterwards
(`--locales en-US`, or the phone's language setting).

## Adding a flow

Add a `testID` to the element (it is not visible and changes no behavior), reference it with
`id:`, and name the file `NN-name.yaml` (`0*` and `1*` are picked up by `config.yaml`). Tag it `new`
so CI runs it in the non-gating new-flows step until it has passed there (see the gating tally).
Do not list a `new` flow in `flowsOrder` (the `--include-tags new` run would fail); when the tag is
dropped, add it to `flowsOrder` among the core flows, before 14-deep-links. Then run `npx jest src/__tests__/maestroTestIds.test.ts src/__tests__/maestroCiCoverage.test.ts`.
A flow that needs its own setup (locale, camera, orientation) gets a tag the core run excludes and
must be named in a script under `.github/scripts/`, or the coverage test fails.
