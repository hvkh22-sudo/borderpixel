# iOS "tap accepted, screen unchanged" (B109), 2026-12-14

Scope: every iOS e2e job log on branch `claude/youthful-volta-vdsr0x` that the GitHub REST API still serves.
That is 112 completed jobs: 93 `ios` and 8 `ios-e2e` jobs in `promptly-ci`, and 11 `ios-stress` runs, from 2026-10-21 to 2026-12-14.
The logs were fetched with `gh api repos/hvkh22-sudo/borderpixel/actions/jobs/<job>/logs`. Artifacts could not be downloaded here.
The failure screenshots in this note were decoded from the base64 blocks that `print-failure-shots.sh` and `print-e2e-diagnostics.sh` write into the logs. 1,791 screenshots were recovered that way.

No app or CI code was changed for this note.

## Summary

- **Confirmed lost taps: 5.** In each, Maestro logged `Tap on id: X... COMPLETED`, and the screen was still the same 9 to 25 s later. All 5 were on **Home**. Three were `home-settings`, one was `home-create` and one was `home-try-sample`.
- **Likely lost taps: 4.** These are core-suite failures in flows 01, 02 and 10. They ran before per-step diagnostics existed, so the step before the failure is not in the log.
- **Same symptom, cause already found and fixed: 6 failures.** The tapped element's centre was covered by another view, or was outside its container, so the tap went to something else (flow 13 footer; iPad create sheet).
- **Rate:**
  - The tap probe lost **1 of 480** first taps (0.2 %), in "immediate" mode only.
  - Since the flow 12 failure in run 47614412110, **0 failures in 188** runs of iOS core flows 01, 02, 10 and 12 (47 each). Over the same period, **0 unexplained lost taps in 961** single-flow tap steps.
- **Cause: not proven.** The leading hypothesis (low to medium confidence) is a test-harness and simulator timing problem. The logs do not rule out the app layer: they cannot show whether the touch reached React Native. See "Skeptic review" at the end.
  - Maestro 2.x on iOS taps once, at coordinates taken from an accessibility snapshot. Every printed command has `retryIfNoChange: false`, and Maestro never checks that the tap did anything.
  - The snapshot can be stale when the touch lands. Two mechanisms are possible:
    - **Covering or layout shift.** Shown only for the cases already fixed (section C). For the B109 cases it is not shown: the timing in A4 is common in passing runs.
    - **Stalls.** A tap step took 96 s or 71 s, and both those taps were lost (median tap step about 3 s). The logs do not show whether the simulator or the app's main thread stalled.
  - The app code for these buttons has no guard that could swallow a tap. `home-settings` is a plain `Pressable` calling `router.push`. That rules out a guard, not the app: React Native's responder, a busy JS thread or the router could still drop the press.
- **Unexplained (low confidence in which layer drops it):** the clean flow 12 case. Home had been on screen for at least 8 s, and the screenshot shows plain Home with no dialog or keyboard. The logs cannot show whether the touch reached React Native. The app-side trace below would settle it.

## Evidence

Timestamps are from the job logs (UTC). "Tap step" is Maestro's own duration from the printed `commands.json` where available. Otherwise it is the time since the previous step finished. Median tap-step times over 2,221 single-flow tap steps are: `home-settings` 3.4 s (265 taps), `home-create` 3.0 s, `create-blank` 3.5 s, `onboarding-start` 3.1 s, `home-try-sample` 2.4 s.

### A. Confirmed: tap COMPLETED, expected screen never appeared

| # | Run (job) · commit · date | Flow / mode | Tap before | Failing step (time after tap) | Timing and context | Retry | Nearby signal |
|---|---|---|---|---|---|---|---|
| A1 | 47614412110 (145994443936) · a8a9828 · 12-06 08:15 | core 12-help (8th flow of the suite, about 12 min in) | `home-settings`, tap step **1.2 s**. Only 3 other `home-settings` taps were ever printed from `commands.json`, all from one stress run, all successful: 1.8, 2.3, 2.7 s. Too few to call 1.2 s unusual | `scrollUntilVisible settings-help` FAILED after 20.3 s | `launchApp` 3.9 s, then the dev-launcher optional taps (8.2 s; before B59), then the onboarding check (7.2 s). The asserts confirm Home was on screen at least 7.8 s before the tap (about 16 s after `launchApp` finished; the screen during the 8.2 s of optional taps is not known). English, not after a reboot | none: core flows are not retried. Next CI run 47705285190 passed | Hierarchy and screenshot at failure: plain Home (checklist, 2 recent scripts). No alert, keyboard or overlay. The app log only covers 08:28 (tail of 80 lines), so it has nothing at 08:15 |
| A2 | 48190716783 (147917491300) · f007b84 · 12-08 | ios-stress probe, `immediate` | `home-settings` right after relaunch, as soon as `home-create` was visible | `appearance-system` not visible within 5 s | `lost first taps 1/20, lost second taps 1`. The second tap is `optional` and only happens if `home-settings` is visible; `lost2` is written either way. So the log does not show that a second tap happened, or that the screen was Home | the round's final wait passed (exit 0) | Counts only. The `lost-*.png` files are artifacts and are not printed to the log |
| A3 | 39854516230 (120089100422) · 8c8ce91 · 10-22 22:18 | Hebrew 07, first flow after the simulator reboot | `home-settings`, tap step **96.4 s** (`assert home-settings visible` 22:17:19, tap COMPLETED 22:18:55) | `scrollUntilVisible settings-subscription` FAILED after 25 s | A stall: Maestro's snapshot and tap took 28 times the median. 96 s is close to XCTest's 30 s responsiveness timeout plus its 60 s work timeout, which apply when the app's main run loop does not answer (both appear in the app log of run 47614412110). So the app's main thread may have been busy, not only the simulator. Not proven either way | non-gating, no retry then | Screenshot: plain Home in Hebrew (RTL) |
| A4 | 39813178551 (119959264489) · d03ce5b · 10-22 17:37 | Hebrew 07, first flow after the reboot | `home-try-sample`, **1.8 s after Home first appeared** (onboarding tap 17:37:44.3, Home visible 44.7, tap COMPLETED 46.5) | `prepare-start` not visible after 16.4 s | Claimed: Home was still loading and the card pushed the button down. **Not shown.** At least 8 passing runs tapped `home-try-sample` 1.8 s or less after Home appeared, and about 20 within 2.0 s. In run 39854516230 (same day) the card was already in the screenshot taken 0.2 s after Home appeared | none (before the open-sample retry) | Screenshot (taken at the failure, 16 s later): Home with the checklist above the empty state. There is no screenshot from the moment of the tap |
| A5 | 46187789929 (141111495656) · 2b3ad45 · 11-28 21:40 | dark tour 08 | `home-create`, tap step **71.2 s**. The back swipe before it took 11 s | `create-blank` (optional, 8 s) WARNED | A stall right after a back swipe that took 11 s. (The dark-mode switch was about 2 min earlier, before the app launched.) | **open-create's second tap worked 2.8 s later** | The only time the open-create retry fired in 201 tour passes |

### B. Likely the same, but the step before the failure was not printed (core suite, folder mode, before the 2026-12-06 diagnostics)

| # | Run (job) · commit · date | Flow | Failure message | Tap that most likely preceded it | Notes |
|---|---|---|---|---|---|
| B1 | 46808628445 (143212890203) · 1ae9591 · 12-02 | 01-first-run | `home-create is visible` false | `onboarding-start` (the only `home-create` wait that follows a tap) | Flow took 2 min 59 s against a typical 1 min 10 s to 1 min 36 s, so the simulator was slow |
| B2 | 46796055986 (143170319497) · 4ebd427 · 12-02 | 02-script-crud | `Element not found: name-form-input` | `folder-chip-new` (the folder sheet never opened) | The search keyboard was most likely still up: `hideKeyboard` WARNED in 233 of 234 iOS runs, so it almost never hides the keyboard on iOS. The chips' ScrollView has `keyboardShouldPersistTaps="handled"`, so the tap should still have arrived |
| B3 | 47578153584 (145856215790) · 11b025e · 12-05 | 10-ai-hidden | `editor-body is visible` false (10 s) | `create-blank` in the form sheet (`router.replace` to the editor) | The diagnostics printed nothing for iOS in this run |
| B4 | 40224888795 (121264050555) · edf8ea7 · 10-25 | 02-script-crud | `Element not found: create-blank` | `home-create` (create sheet never opened) | The next commit, 2d68e2f, added open-create's wait-and-tap-again for exactly this |

### C. Same symptom, cause found (shows how the mechanism works)

| Runs | What happened | Fix |
|---|---|---|
| 48192666973 (147924490884), 48206732908 (147973469017), iPad tour, 12-09 | Tap `create-blank` COMPLETED, `editor-body` FAILED. Screenshot: Home with **no new blank script**, so `onPress` never ran. The option lay below the iPad form-sheet card; the tap landed outside the card and closed the sheet | cd99163 (sheet opens tall on iPad, `sheetDetents.ts`) |
| 46191694673, 46286433935, 46286490684, 46296117500, flow 13, 11-28 and 11-29 | Tap `mode-manual` accepted, mode unchanged: the fixed "Open camera" footer covered the button's centre and took the tap | 5bc74b0 (`centerElement: true` before the tap) |
| 39800282674, 39827429632, Hebrew 07, 10-22 | `home-create` not visible after the back step. The back swipe started from the left edge in RTL | 53d85e0 (swipe from either edge). Not a tap |

### Slow but not lost (transitions can take longer than the optional waits)

- 41044843350 (124039425557): Setup appeared **10.4 s** after the `home-try-sample` tap. The optional 8 s wait WARNED, and the tap-again branch was then skipped because Setup was already there.
- 48410551793 (148685201678), iPad: Settings had still not appeared **6.8 s** after the `home-settings` tap, and came up a moment later.

### Excluded (different cause)

- Stress run 49176160037: `06-paywall` failed 3 of 3 on `paywall-terms`. This is deterministic: the B48 link text has no separate id on iOS.
- Flow 14 deep links: the system "Open in app?" dialog.
- 15 Hebrew-flow failures: the iOS driver did not start in time after the reboot (no step ran).
- 46504991877: 5 flows failed at launch.
- Flow 17: a long-press was eaten by the keyboard (fixed in cd99163).

### Denominators

- iOS core flows over all reachable runs:
  - 01: 115 runs, 1 failure.
  - 02: 115 runs, 5 failures (two of them from flow-writing on 10-21).
  - 10: 66 runs, 2 failures.
  - 12: 65 runs, 2 failures.
  - One failure each in 10 and 12 is from launch-failure run 46504991877.
- After 2026-12-06 08:16 (the flow 12 failure): 403 core-flow executions. The only failures were 06-paywall (3, excluded) and 17 (2, keyboard, fixed). Flows 01, 02, 10 and 12 passed 47 of 47 each. Hebrew core flows: 32 of 32.
- Tap probe:
  - 8 runs × 60 first taps = 480: 1 lost. By mode: immediate 1/160, delayed 0/160, after Back 0/160.
  - Caveat: the printed step counts read 1, because Maestro lists a repeated command once. The probe durations (380 to 1,100 s per mode) show all rounds ran.
- Single-flow tap steps: 2,221.
  - 13 took more than 10 s and 2 took more than 60 s. **Both taps over 60 s were lost (A3, A5).**
  - The other 11 taps of 10 to 50 s all worked (for example 22.8, 25.7, 34.2 and 49.4 s). The 60 s line was chosen after looking at the data, and n = 2.

## Patterns

- **Screen:** all 5 confirmed losses were taps *on Home*. But 740 of the 2,221 single-flow taps (33 %) are on Home, and the probe only taps Home, so this is weak evidence (4 of 4 non-probe cases, p about 0.01). Home is the screen whose content arrives after the first frame:
  - `useFocusData` reloads on focus;
  - the 3-step card appears once `useFirstRun` is hydrated;
  - `reconcile` updates the step flags;
  - the recovered-takes card can appear.

  The likely cases add the hand-offs from onboarding to Home (01), from the library to the folder sheet (02) and from the create form sheet to the editor (10).
- **Element:** `home-settings` 3 of 5. It sits in the top bar, which does not move, so a layout shift does not explain those three. The other two (`home-try-sample`, `home-create`) sit in the content area, which does move while Home loads.
- **Time since launch:**
  - Two cases within about 2 s of Home's first frame (A2, A4).
  - One about 17 s after launch on a static screen (A1).
  - Two long after launch, but right after a simulator stall (A3, A5).
- **Simulator stalls:** the two taps over 60 s (A3, A5) were both lost. The two Hebrew cases (A3, A4) were the first flow after a simulator reboot.
- **Language:** 2 Hebrew, 3 English. No link with RTL or Hebrew. The Hebrew core flows passed 32 of 32 since 12-06.
- **Build, OS and device:** every job ran a Release simulator build of the same setup: `macos-26-arm64`, Xcode 26.6, iPhone 17 Pro, iOS 26.5. CI has no debug-build or other-OS runs to compare against.
- **Maestro version:** unpinned (latest) until 12-09, 2.13.0 since. Every lost tap was on the unpinned versions, but the drop to zero began on 12-06, before the pin, so the pin cannot be credited.
- **When:** the losses cluster from 10-22 to 12-08. None since, in about 30 iOS CI runs and 2 stress runs.

## What the app code shows

- `home-settings` (`src/app/index.tsx:83`) is an `IconButton`: a `Pressable` with `hitSlop={8}` and `onPress={() => router.push('/settings')}` (`src/components/IconButton.tsx`). It has no `useSingleFlight` guard, no debounce and no `disabled` state, so no app *guard* can ignore this tap. React Native's press handling and the router call are not excluded.
- `home-create`, `home-try-sample` and the checklist action go through `useSingleFlight` (`src/hooks/useSingleFlight.ts`, added 12-05 in 4def1d7). It ignores taps only while its own action runs plus 800 ms, and each screen has its own guard. Most of the losses (10-22 to 12-02) happened before it existed. It cannot explain them.
- `onboarding-start` calls `finish` synchronously: set the flag, then `router.replace('/')`. `create-blank` creates the script, then calls `router.replace('/scripts/<id>')` from a `formSheet` (`src/app/create.tsx`). In the iPad case (C) the screenshot shows no new script, so `onPress` never ran: the touch missed.
- Nothing global resets navigation:
  - `router.replace('/')` appears only in onboarding, Privacy › Delete all, the error screen and not-found.
  - `AppState` listeners only flush settings and analytics.
  - The root `Navigator` swaps the `Stack` for a spinner only before `ready`, and `ready` never goes back to false.
- Home's layout moves after the first frame. The card, the sample button and the recent lists render only once `data` and `firstRunHydrated` arrive. The comment in `open-sample.yaml` ("can shift the button while it is being tapped") was written right after A4 as a hypothesis, so it is not independent evidence.
- The bottom `Sheet` (`src/components/Sheet.tsx`) is an RN `Modal`. Its own comment notes that iOS cannot present a modal while another is still animating out. Flow 02 opens it right after typing in the search field.

## Cause hypothesis

**Cause not proven. Leading hypothesis (low to medium confidence): harness and simulator timing.** Maestro takes an accessibility snapshot, taps the element's centre once and moves on. Every printed `tapOnElement` has `retryIfNoChange: false`. A tap is lost when the snapshot no longer matches the screen when the touch lands. Three possible ways:

1. **The element is covered or outside its container.** Shown: flow 13's footer and the iPad sheet both caused this and are fixed. None of the 5 A cases shows this.
2. **The element moves after the snapshot.** Home loads in steps. Not shown for A4: the same tap timing passes routinely, and open-sample's second tap fired 0 times in 234 passes (open-create's once in 201, A5).
3. **A stall.** XCTest snapshots run on the app's main run loop, and a 71 to 96 s tap step means the app or the simulator was busy. Both such taps were lost. Which of the two was busy is not known; if it was the app's main thread, that is an app-side problem.

No app guard can swallow these taps (synchronous `router.push` or `replace`, no single-flight on `home-settings`), and the screenshots show no overlay. That does not exclude the app: the trace below is needed.

**Residual (low confidence in which layer drops it):** A1, and A2's lost second tap, happened on a Home that had settled. The tap step in A1 was short (1.2 s against 1.8 to 2.7 s for successful ones), which fits "the screen did not change at all" rather than a late navigation. The logs cannot show whether the touch reached React Native. Three candidates remain:

- the XCTest/simulator event synthesis dropped it;
- UIKit dropped it during the app's start-up activation (A2 was immediate mode, right after relaunch);
- React Native cancelled the press.

## What would confirm it

1. **App-side touch trace, CI builds only** (for example `EXPO_PUBLIC_E2E_TRACE=1`). For each testID'd `Pressable`, log `pressIn`, `press` and the `router` call with a monotonic timestamp. Have `ios-e2e.sh` print `log show --predicate 'process == "Promptly" AND eventMessage CONTAINS "E2E_TAP"'` for the run, unfiltered by `error|fault`. The current log section is the last 80 error lines and missed A1 entirely. Reading it:
   - no `pressIn` at the tap time: the touch never reached RN (XCTest or UIKit layer);
   - `pressIn` but no `press`: RN cancelled the press (responder taken, or the element moved);
   - `press` but no screen change: a navigation problem.
2. **Unfiltered system log around the failing step** (±15 s, including SpringBoard and backboardd), with the step times from `commands.json`. This would catch a short-lived system alert or banner, which the end-of-flow screenshot can miss.
3. **Probe screenshots in the log.** Run `print-failure-shots.sh` over `probe/` in `ios-stress.sh` so `lost-*.png` can be read without artifacts. That is how this note read 1,791 screenshots.
4. **A wider probe.**
   - Add `create-blank` (form sheet) and `onboarding-start` (after `clearState`) to the probe.
   - Bucket taps by time since Home's first frame.
   - Run at least 1,500 immediate-mode taps. At 0.2 %, that should show about 3 events.
5. **Flag slow taps.** In `print-e2e-diagnostics.sh`, flag any tap step over 10 s, so stalls show up next to the failure.

**Done in CI scripts (2026-12-14, wave 7; report only, not yet run on CI):** step 3 (`ios-stress.sh`
prints the `lost*-*.png` shots, at most 20), step 4 except the volume (`create-blank` and
`onboarding-start` targets, four time buckets, one `PROBE-TALLY` line per probe run; a relaunch round
takes about 32 s, so one 180-minute job cannot reach 1,500 immediate taps and the tallies have to be
summed over runs), and step 5 (`=== SLOW-TAP` lines from `print-e2e-diagnostics.sh`, passed flows
included). The buckets measure from "source screen seen" to the end of the tap step, not from Home's
first frame, which Maestro cannot see.

**Counting runs (2026-12-15):** 240 immediate taps so far over four stress runs, 0 lost. A round took
about 24 s on run 49455596161 (20 rounds of each pair in 7.8-9.5 min), and two of the five default
pairs (delayed, back) add no immediate taps. The workflow input `probe_runs` (script variable
`STRESS_PROBE_RUNS`) picks the pairs, so a run that only counts taps can use
`settings:immediate create-blank:immediate onboarding-start:immediate` with `suite_rounds` 0 and
`flow14_rounds` 0: about 115 rounds per pair fit the 145-minute budget, about 345 immediate taps per
run, so about four such runs reach 1,500.

## Proposed fix (test harness; no app change justified yet)

1. **One shared "tap and expect" helper.** For example `.maestro/shared/tap-expect.yaml` with `TAP_ID`, `EXPECT_ID` and `WAIT_MS`:
   - tap `TAP_ID`;
   - wait up to 8 s for `EXPECT_ID` (optional);
   - if `EXPECT_ID` is not visible **and `TAP_ID` is still visible** (still on the source screen, so there is no double navigation), take `retap-${TAP_ID}` and tap again;
   - wait up to 15 s for `EXPECT_ID`.

   Use it for these taps:

   | Tap | Expected screen | Flows |
   |---|---|---|
   | `home-settings` | Settings | 06, 09, 12, 15, tours |
   | `onboarding-start` | `home-create` | 01, skip-onboarding |
   | `create-blank` | `editor-body` | 02, 10, 17 |
   | `folder-chip-new` | `name-form-input` | 02 |

   This is the pattern `open-create.yaml` and `open-sample.yaml` already use. Prefer it to `retryTapIfNoChange: true`, which retaps blindly when a screen is only slow (see the 10.4 s Setup case) and can push `/settings` twice, because `home-settings` has no single-flight guard.
2. **Keep the masking visible.** `ios-e2e.sh` counts `retap-*.png` under `e2e-ios/out*` and prints a `::warning::` with the count (the B45 pattern). A rising count is a signal, not noise.
3. **Let Home settle before its first tap.** In `skip-onboarding.yaml`, after `home-create`, wait (optional, 5 s) for content that arrives only after the load: `id: "(first-run-checklist|home-script-item|home-try-sample)"`.
   - This matters more since B59 (2026-12-13). B59 removed about 8 s of incidental settle time per launch, so the first Home tap now follows Home's first frame more closely, which is the A2/A4 timing.
   - An optional tiny app change would make this exact: a non-accessible `testID="home-ready"` view rendered once `data && firstRunHydrated`.
4. **App fix:** none proposed until the trace (confirmation step 1) shows `pressIn` without `press`. If it does, look at what takes the responder on Home at that moment.

User impact: unknown, probably low. All evidence is from the Simulator and nothing was tested on a phone. Because the app layer is not excluded, the retap helper can hide a real app problem; keep the `retap-*` count visible and add the trace before calling this closed.

## Skeptic review (2026-12-14)

I re-read the job logs for A1 to A5, B1, B2 and B4 with `gh api .../jobs/<id>/logs`. I also checked the same taps in passing runs and the screenshots decoded from the logs.

**What I confirmed:**
- **The failures happened as described.** A1: tap COMPLETED in 1.2 s, then `settings-help` FAILED after 20.3 s, and the hierarchy shows plain Home. A3: tap step 96.4 s. A4: tap 1.8 s after Home appeared. A5: tap step 71.2 s, then the second tap worked.
- **The probe counts and the core-flow pass counts are right.** Probe: 1/160 immediate, 0 in the other modes. Core flows 01, 02, 10 and 12: 47/47 each since 12-06 08:16.
- **open-create's retap fired once in 201 passes, and open-sample's 0 times in 234.**
- **`home-settings` has no app guard.**

**Where the first draft overstated (now corrected above):**
- **A4 timing.** The "layout shift" is not supported. Tapping `home-try-sample` 1.3 to 2.0 s after Home appears is routine in passing runs. A same-day run already had the card 0.2 s after Home appeared.
- **A1.** "Shortest tap step" rests on 3 comparison taps from one stress run. "Home static about 17 s" is really at least 7.8 s, confirmed.
- **A2.** "The second tap was lost too" is not shown. That tap is optional, `lost2` is written whether or not it happened, and nobody has read the screenshot.
- **Stalls.** "Simulator stall" is a label, not a finding. The 96 s step matches XCTest's 30 s plus 60 s main-run-loop timeouts. That points as much at a busy app main thread as at the simulator. The 60 s threshold was picked after the fact (n = 2). Taps of up to 49 s worked.
- **"All on Home."** A third of all taps are on Home, so this is weak evidence.
- **"App logic ruled out."** Only app *guards* are ruled out.

**Alternatives not excluded:**
- the app's main or JS thread was busy and dropped or cancelled the press;
- a transient system UI that the end-of-flow screenshot missed;
- in A3 and A5, the go-back helper's extra edge swipes on Home. `go-back.yaml` always swipes from both edges when "Back" is no longer visible, even after a successful Back tap. This also happens in passing runs, so it is not shown to matter.

**Verdict: weak.** The failures are real and rare, and the harness/timing hypothesis is plausible. But the cause is not proven. Two of the three mechanisms are not shown for the B109 cases, and the residual cases (A1, A2) have no explanation. The retap helper is a reasonable way to keep CI green, but it is mitigation, not a fix. Ship it together with the app-side tap trace (confirmation step 1) and the visible `retap-*` count.
