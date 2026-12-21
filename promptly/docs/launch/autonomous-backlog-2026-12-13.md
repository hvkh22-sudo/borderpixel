# Autonomous backlog for overnight work (2026-12-13)

One merged backlog built from 278 raw items from six scouts (plans, code, docs, ci-e2e, product-ux, launch-ops).
Duplicates are merged and each merged item names the scouts it came from. Items that are already done or too vague were dropped (see the end of this file).
Doubtful evidence was spot-checked in the repo before an item was kept. "Checked:" in an item means the claim was re-read in code, config or CI today.

## Rules for whoever picks these up

**Hard limits.** Work that needs any of the following is not autonomous and is listed under "Founder-blocked":
spend or paid infrastructure (including `AI_ENABLED=true`), the final app name, final prices, store submission, publishing or TestFlight upload, production credentials or secrets, sending private content to a new processor or SDK, material scope changes, legal representations, destructive git, editing `ios/` or `android/`, and anything that needs a real phone.

- `ios/` and `android/` mean the generated prebuild folders `promptly/ios` and `promptly/android`, which are git-ignored (`promptly/.gitignore:44-45`). Native module source under `modules/promptly-media/{ios,android}` counts as source code. Changes to native module behaviour that only a phone can confirm are still deferred to Wave 6. If the founder reads the limit more strictly, move B117 and B118 to the founder-blocked list.
- **Founder decisions already made, which these items apply:** Voice Follow is free for 10 takes and then Pro. Everything else is free. Burn-in and AI stay OFF in the production build. The support e-mail is the founder's. Android backup is on and disclosed. iPad is supported.

**Verification standard.**
1. Test first: write a failing test (Jest, Vitest, a Maestro flow or a script check) that shows the problem, then fix it.
2. Run local checks: `npm run typecheck && npm run lint && npm test` in `promptly/`, plus `cd server && npm run typecheck && npm test` when server code changes.
3. CI must be green for the pushed commit, with run IDs written in `QUALITY_CHECKLIST.md`. An e2e flow counts only after it has passed on the CI emulator or simulator, not by assuming it would.
4. Report honestly in three parts: **Implemented** (what changed), **Tested** (which tests or CI runs prove it), and **Not tested** (what still needs a phone, a store, a secret or a founder decision). Never write "verified" for something that was only compiled.
5. Do not run git commands that rewrite history or delete work. Do not deploy server code. Do not dispatch release or upload workflows.

**Reading an item.** Size: S is under 2 h, M is half a day, L is a day or more. "Parallel" lists the files or folders the item touches and the items it conflicts with. Items in the same wave that touch different files can run at the same time. Within a wave, items are listed in dependency order.

**Counts.** 142 items: 122 autonomous in six waves and 20 founder-blocked.

## Status (overnight 2026-12-13 to 12-14)

"Done" means implemented with local checks passing (typecheck, lint, Jest, server tests,
storeClaims). CI evidence is per commit in `QUALITY_CHECKLIST.md`; e2e items count only once
the CI run that executes them is green.
Rows are in time order, so a later row about an item supersedes an earlier one. (On 2026-12-18 four rows from
2026-12-14 that had been appended after the 2026-12-16 rows were moved up to their place, after B91/B93.)

| Items | Status | Commit |
|---|---|---|
| B2, B3, B5 | Done | df3fddc |
| B4, B6–B19, F7 | Done | 1285a12 |
| B20–B22, B24–B40, B42 | Done | 0f5b903 |
| B41 | Partial: exact free-take count and a used-up message; the rest needs F6 | 0f5b903 |
| B23 | Done: reviewed run 49170628105. The Hebrew iPad set was short (no Voice Follow at that launch); the store flow now fails on a short set. Re-run on 283c021 (run 49204129186) passed: 7 languages, iPhone and iPad, every set 5/5 | ecb4d50 |
| B43–B46, B48, B50, B52, B57 | Done (B45/B46 gates are new; first CI run on 7e1d525) | 7e1d525 |
| B49, B51, B53–B56 | Done as non-gating flows (android-e2e-extra, offline, upgrade) | 7e1d525 |
| B47 | Partial: export flow updated; CI APK still sets the burn-in flag on Android | 7e1d525 |
| B1 | Ongoing: every commit tonight is checked in CI | — |
| B64, B71–B75, B77–B82, B84, B88, B92, B95–B98 | Done | 7e35644 |
| B76 | Partial: Counters tests; no coverage script (needs a new dev dependency) | 7e35644 |
| B85, B99 | Partial: the scrim and permission copy done; some sub-items left (see the commit) | 7e35644 |
| B86, B87 | Partial: app part / doc part only; the CI large-text run is not added | 7e35644 |
| B90, B91, B93, B94, B100 | Partial: see the commit message; store locale texts are machine drafts that need native review | 7e35644 |
| B83 | Deferred by me: a Keychain counter that survives a reinstall has privacy implications. Founder decision | — |
| B89 | Deferred: landscape takes are a scope change and need a phone | — |
| B23 follow-up | The Android CI APK showed the burn-in captions point; the guard accepts either point | 7e60f09 |
| B111, B113–B116, B120, B78 follow-up | Done (B113 each sub-feature small and droppable) | 0b809d5, 59f56a2 |
| B47, B59–B61, B63, B67, B106, B107, B112, B121 | Done; first proof is the CI run on bbe6db2 (new paths non-gating) | bbe6db2 |
| B58, B62, B65, B68–B70, B101, B103, B108, B110 | Partial: see the commit; B110 headlines are machine drafts | bbe6db2 |
| B104, B105 | Deferred: no honest simulator first-frame metric without app code / a new token permission | — |
| B109 | Not done: needs CI artifacts this container cannot download | — |
| B117, B118, B119 | Not started: native changes need a phone to confirm; refactors are post-launch | — |
| B102 | Done: `.github/actions/setup-maestro` (pinned zip, sha256, cache) replaces every curl-pipe-bash install. First CI run 49214478754: the action passed on Linux and macOS | 8d8f5ea |
| B122 | Skipped: no native-review sign-off exists yet | — |
| B90, B99 | Done: dates and times follow the app language on every screen; Settings asks before resetting the prompter (7 languages) | 998c398, c51d888 |
| B91, B93, B94, B118 (note) | Done: plan, summary and runbook corrections; localized listing draft; release-notes step; research note on the iOS Simulator burn-in crash | adb2f94, 1839c81 |
| B58, B65 | Done; first CI run on 71b6e9d: ios-build and ios-stress failed in select-xcode.sh, whose fallback loop does not parse in macOS bash 3.2. Fixed in 52e051b, plus a Jest check that every CI shell script and run block parses the bash 3.2 way. On 52e051b Select Xcode, ccache install and pod install passed; ccache timing needs a second push | 5944eb3, 52e051b |
| B101, B103 | Done: store-screenshot runs reuse a CI app and compare; APK size budgets now gate (71b6e9d: 79.85 of 86.25 MB, arm64 46.98 of 50.75, x86_64 47.54 of 51.50). The 71b6e9d screenshot run never got a macOS runner (GitHub capacity), so the reuse path is unproven | 5944eb3, 8a0a858 |
| B69, B70 | B70 done: safe-zone side check PASS for he and en on 71b6e9d. B69 partial: flow 13 now gets past Retake, then failed on mode-timed (Setup kept its scroll); fixed in cdb609d, not yet re-run | 0f12afa, d168a92, cdb609d |
| B62, B108, B109 | Partial: flow 14 x20 in ios-stress (not run yet: ios-stress also failed in select-xcode on 71b6e9d), iOS home-screen shots, SLOW-TAP flag (3 slow record-button taps over 10 s on 71b6e9d Android) | dac374c, 2563513 |
| B85 | Done for review: android-e2e prints the record-screen shots. Reviewed on 71b6e9d (job 151854530770, emulator camera scene): the footnote and timer pills read clearly; the white script text on its semi-transparent panel has weaker contrast where the scene behind is bright. Emulator only, not a phone | 0f12afa |
| B86 | Partial: render tests, plus CI tours at font scale 2.0 (Android) and AX5 (iOS). Android 2.0 tour 7/7 on 71b6e9d, reviewed: no control cut off, long editor titles end in an ellipsis, Setup scrolls under its fixed Open camera bar. The iOS AX5 tour has not run yet (ios-build failed on 71b6e9d, see B65). Clipping on a phone not checked | 0f12afa, dac374c |
| B87 | Done (report only): on 71b6e9d Home 8, Setup 10, Record 9 and Settings 13 clickables, none without a label (emulator, English; iOS not wired). The step took 187 s and pushed the gating android-e2e job to 56.2 of its 60 minutes, so it now runs last in android-e2e-extra; the limit is unchanged | 0f12afa, cdb609d |
| B100 | Done: flow 02 now also checks Create › Blank › Back. On 71b6e9d it found a race (Home listed the empty script that was being discarded); Home and the Library now reload once the discard lands, with tests that fail without the fix | 0f12afa, cdb609d |
| B53 | Reopened, then fixed in the check: the step had reported FAIL on every run since it was added (the row above listing B53 as done was wrong). bmgr printed `Package app.promptly.placeholder with result: Backup is not allowed` because the step force-stopped the app first, and Android skips stopped packages when it picks what to back up; the generated manifest has allowBackup=true (B121). The step now closes the app with HOME + `am kill`, and judges the backup by the app's own result line instead of any "Success" (the @pm@ line). `scripts/__tests__/backupRoundTrip.test.js` fails on the old step. The first CI run of the new step is pending | this commit |
| B55 | Reopened, then fixed in the check: every CI run so far ended INCONCLUSIVE (screenshot text-edge density 0.0013-0.0016 under the 0.003 floor) although the marker text is plainly visible in the screenshot and absent from the recorded frame (job 151928162322, reviewed by eye). The detector only counted white pixels next to near-black ones, and the prompter text sits on a grey semi-transparent panel. It now counts white pixels next to a pixel at least 100 levels darker; on those CI images: screenshot 0.0286, recorded frame 0.0008 (3 %), the frame with the marker drawn on it 0.0100 (35 %), so the leak limit went from 50 % to 15 %. `scripts/__tests__/overlayCheck.test.js` fails on the old detector. Emulator evidence only; F12 (phone) stays open | this commit |
| B49 | Partial: flow 20 portrait PASS, landscape FAIL on the last iOS run that reached it (job 151417782277): after typing in the editor, hideKeyboard landed on the record button, so the app was already on Setup when the flow tapped `editor-record`. The tap in `11-store.yaml` and `shared/new-script-to-prepare.yaml` now runs only while Setup is not shown; Setup is still asserted right after. Promotion still needs 5 consecutive runs with both orientations PASS | this commit |
| B58 | Reopened: ios-build on 52e051b and cdb609d passed (43.9 and 43.6 min, 40 min of it in xcodebuild), but `ccache -s` counted 0 reads, 0 files after the build, although pod install printed "Setting CC, LD, CXX & LDPLUSPLUS build settings". So no compile went through the wrapper. The build step now prints how many CompileC and SwiftCompile steps ran and whether their commands name ccache-clang, to tell "Xcode ignored CC" from "almost nothing is compiled by clang" before changing build settings | this commit |
| B62 | Done: flow 14 passed 20 of 20 in promptly-ios-stress (run 49385497274, bd4c6fd; the same run's tap probe lost 0 of 100 taps and the core suite passed 3 of 3), so it left `ios-flaky` and now runs in the gating iOS core run; its separate non-gating step is gone. `iosE2eScripts.test.js` fails while the tag is still there. First gating CI run pending | this commit |
| B109 | Evidence: run 49385497274 (bd4c6fd) probe: 100 taps in five mode/target pairs, 0 lost, 60 of them immediate (B109 wants 1,500 immediate taps in total before a conclusion) | — |
| Play screenshots (en) | Open: on bd4c6fd the English Play store flow failed twice in `shared/launch.yaml` (the app was not shown after a clear-state launch; the screen just before showed Home normally, and the Hebrew run after it passed), so frame-play failed on "en raw: 0 file(s)". Not seen on c45aa88 or af0f0d9. The step now prints the focused window and Maestro's failure details when it fails | this commit |
| B58 | Cause narrowed (acc191c, job 152085669850): 1,612 compile commands went through RN's ccache-clang.sh, yet ccache counted 0 reads in CCACHE_DIR, so the compiles do not see the job's CCACHE_* variables or CCACHE_BINARY. Install ccache now writes cache_dir, max_size and compiler_check to ccache's system config and exports CCACHE_BINARY; the stats step also counts files in the macOS default cache dir. `iosCiPins.test.js` fails on the old step. Needs two runs to show hits | this commit |
| B45 safe-zone-en | Open: failed once on e4bd194 (job 152096168141; Setup reached, `prepare-safe-zone` not found while scrolling down), passed on acc191c and every earlier run checked. No screenshot was taken for en; the step now saves one and prints Maestro's failing steps for both languages. No retry added | this commit |
| B62 | Reopened: in its first gating run (acc191c, ios-e2e job 152115840579) flow 14 failed once: the 'Open in "Promptly"?' alert was on screen and its "Open" was tapped, the alert went away, and Home stayed (no "This take no longer exists." sheet, no crash report). It passed 20 of 20 again in promptly-ios-stress on e4bd194 (run 49409988871; 40 of 40 isolated rounds in total, plus 3 core-suite rounds), so about 1 in 44. Cause unknown: iOS not handing over the URL, or the app not presenting the export form sheet. The end-of-run app log did not cover that moment (its last 80 lines were the XCTest driver's "(error: (null))" lines). New `ios-link-log.sh` prints the simulator's URL-opening and presentation lines (Promptly, SpringBoard, CoreServicesUIAgent) when the core run or a stress flow 14 round fails; the app log drops the driver's lines. Flow 14 stays gating, no retry added | this commit |
| B109 | Evidence: 120 immediate taps so far, 0 lost (60 in run 49385497274 on bd4c6fd, 60 in run 49409988871 on e4bd194; B109 wants 1,500) | — |
| B68, B69, B50 (new flows) | Android: gating since this commit as one gate `new-flows` (same step, no retry): every Android run since each flow's last change passed (6 to 11 runs; table in `docs/plans/2026-12-13-e2e-gating-tally.md`). iOS: still reported only (4 runs, 14-deep-links-not-found failed once on 52e051b); promote after 5 in a row. `androidNewFlowsGate.test.js` fails without the gate | this commit |
| B76 | Done: `@vitest/coverage-v8` 5.0.5 (free dev dependency of `server/` only, same version as vitest; founder approval of 2026-12-14 covers it), `npm run test:coverage` with floors a little under today's coverage (statements 85, branches 78, functions 85, lines 90; measured 88.9 / 81.9 / 89.4 / 94.4 before the new llm tests), run by the CI Server step in place of `npm test`. New `llm.test.ts` cases cover the success path and every error mapping (llm.ts was at 62 % of statements). `serverCoverage.test.js` pins the script, floors and CI step | this commit |
| B66 | Done in 0fdbf54 (row was missing): android and ios-build keep `gradle.log` / `build.log` (plus Podfile.lock) as a 7-day artifact when the job fails. `buildLogUpload.test.js` now pins both steps. Not proven with a deliberate compile error (that needs a scratch branch; pushes stay on this branch) | 0fdbf54, this commit |
| B58 | ccache works since 9ec82a5: on 9d6392b (job 152177188804) it counted 1,378 misses and wrote 1.3 GB, but that cache was not saved because the job had restored an empty one under the same key (saved before ccache worked). Key bumped to v2; the build step prints the restored file count. Hits and the time saved not measured yet | this commit |
| B62 | Investigated (7-agent code review, no device): no proven cause. Two hypotheses survive: (A) the app got the URL but react-native-screens 4.30.0 never presented the export form sheet (RNSScreenStack.mm setModalViewControllers has no retry for modals, unlike pushes; a failed present leaves `_updatingModals` set, so later sheets would fail too: a user-facing bug), or (B) iOS never handed the URL to the app (a test artifact). Not a fix yet. Flow 14 now runs a probe only when it fails: it opens the Create sheet and takes two screenshots (Create not opening points to A). `ios-link-log.sh` now reads info-level lines (`--info`) and also matches "presentation is in progress", "with no listeners registered" and "RNScreens" | this commit |
| B62 | Cause found for 2 failures: promptly-ios-stress run 49437208539 (9d6392b) failed flow 14 in rounds 1 and 2 of 20. Round 1: iOS showed no 'Open in "Promptly"?' alert within 30 s of `openLink`. Round 2: that alert came up minutes later over the next launch and blocked it; when `onFlowComplete` tapped Open, the log shows SpringBoard sending and Promptly receiving the `UIOpenURLAction`. So iOS's alert can be very late (a simulator/harness effect, not the app). The same run's iOS e2e (job 152192897911) passed flow 14 in the gating core run. Fix: `open-link.yaml` / `open-link-id.yaml` ask for the link once more only when no alert has shown and the screen is not there (the app is not involved before the alert is confirmed); `launch.yaml` cancels (never confirms) a stray link alert on iOS. Both leave a marker screenshot that ios-e2e.sh (`::warning::`) and ios-stress.sh count. The acc191c failure (alert confirmed, no screen) is not explained by this; the failure probe stays | this commit |
| B58 | Done: ccache hits on CI. 819e900 saved the v2 cache (1.3 GB); on 6196601 (job 152239673644) ccache counted 1,378 hits of 1,378, xcodebuild took 11.0 min (was about 30) and ios-build 14.4 min (was about 43). Native-input changes start an empty cache once | this commit |
| B68 (new-flows gate) | First gating failure (6196601, android-e2e job 152250252248): flow 12 pressed Back once after paste then undo and stayed in the editor (screenshot: empty editor, body focused, no keyboard drawn); flow 02 then failed on the untitled script flow 12 left behind (the app was relaunched before the editor could discard it). Flow 02's blank-script step already allowed that the empty editor keeps its body focused, so on Android the first Back may only close the keyboard. New `shared/leave-editor.yaml` presses Back a second time only while the editor body is still on screen, never a third; flows 12 and 02 (twice) use it and still wait for Home. Not hideKeyboard (it presses Back on Android when no keyboard is up). `leaveEditor.test.js` fails without it. Cause consistent with the screenshot, not proven; the gate stays | this commit |
| B45 (safe-zone-en) | Cause found for the second gating failure (7abfb59, job 152191700243): flow 19's scroll to the safe-zone switch timed out at its default 20 s with the switch fully on screen after the last swipe (decoded failure screenshot). The switch is about six swipes down Prepare and each swipe plus settle takes ~3 s: that step took 19.8 s (pass, he) and 22.2 s (fail, en) in that job, 16.1 s and 15.4 s on 6196601; every other scroll in those jobs took 0.1-5.5 s. That one step now has 40 s (about twice the slowest pass), like record-timed-take's measured 30 s; `safeZoneScroll.test.js` pins it and that no other scroll exceeds 20 s. No retry added | this commit |
| B68 (iOS new flows), B62 | App bug found by CI: a stale captions link on a device without caption support showed "Automatic captions aren't available on this device yet" instead of "This take no longer exists." (ios-e2e on d4866e6, job 152255449513: 14-deep-links-not-found reached Captions on the simulator, whose speech recognition was unavailable). `captions/[id].tsx` now checks for the missing take before device support; two render tests (one fails without the fix). The link helper asked for the link again once in that flow: the alert counter's warning there came from the wrong screen, not from a late alert. iOS new flows: 01, 02, 06, 12, 13 passed 6 of 6 runs; 14-deep-links-not-found failed 2 of 6 (52e051b differently: Home not visible) | this commit |
| B68, B45, B62 (CI on d79e169, run 49483007928) | Android: every job green; the new-flows gate passed (flows 12 and 02 with `leave-editor.yaml`); safe-zone he and en passed, and their scroll took 19.1 s and 19.5 s, just under the old 20 s limit, so the 40 s budget was needed. iOS: core flow 14 failed again (job 152340273905), everything else passed, including all 6 new flows and iPad. New evidence: the simulator log shows the URL delivered to Promptly 7 ms after SpringBoard sent it; Home stayed for about 30 s; then the failure probe tapped "Create a video" and the EXPORT sheet ("This take no longer exists.") appeared instead of Create. So the app had navigated, but the sheet reached the screen only on the next touch. That rules out "iOS never delivered the URL" for this case and points at the app (sheet presentation or the commit reaching the screen), which a user tapping a link could also hit. Root cause investigation running | this commit |
| B62 | Investigated (4-agent workflow: two independent source traces, design, adversarial review; no device): the two traces disagree. One finds every react-native-screens 4.30.0 skip either self-healing or permanently stuck, so the sheet must have reached native late (upstream delay). The other finds the JS/Fabric path has no wait, so native must have held it. The review adds a third case that fits the 0.6 detent and the missing Create best: UIKit started the presentation but did not finish it until the next touch. No fix yet: an app-side nudge would be a guess. Added a temporary navigation trace instead: `[navtrace]` lines (console.info, route names and a link's first path segment only, never ids; `services/navTrace.ts`, `components/NavTrace.tsx`, Stack transitionStart/End listeners), a `boot` line as positive control, and `.github/scripts/ios-navtrace.sh`, which streams them live during the iOS core run (os_log keeps Info lines only in memory, which is why `log show` never had JS lines) and prints them around the export link when the core run fails. The stream's own header line is not counted. Flow 14's failure probe adds a late screenshot. The stress script gets the same capture in a second push, once a simulator app with the trace exists. Remove the trace when B62 is closed | this commit |
| B62, B109, B68 (CI on c795861 and 3e6e99f) | promptly-ci run 49494579317 (c795861, includes the captions fix): every job green; iOS core flow 14 passed; 14-deep-links-not-found passed (the captions screen now says the take is gone). One non-gating iOS new flow failed: 06-paywall-links tapped Terms, Safari did open the site, but only after more than 15 s (the step took 22.3 s; Safari's first-launch Start Page, `IsPageLoaded=false`), so `paywall-title` was still visible at the timeout. That is a first Safari launch on a fresh simulator, not the app; the iOS new-flows count restarts. promptly-ios-stress run 49494579414 (c795861, app without the trace): flow 14 passed 20 of 20, the core suite 3 of 3, and the probe lost 0 of 60 immediate taps (B109: 300 so far, 0 lost). Android green on 3e6e99f and c6e16f5 | this commit |
| B62, B109 (trace runs) | The navigation trace capture works on CI: promptly-ios-stress run 49515639915 (c6e16f5, app from 3e6e99f) captured 15-17 `[navtrace]` lines and 1 app start in every one of 20 flow 14 rounds (the positive control), and ios-e2e on 3e6e99f (job 152440835222) captured 167 lines and 11 app starts over the core run. Flow 14 passed in both (stress 20 of 20, core run PASS), so no failure to read yet; all iOS new flows passed on 3e6e99f, including 06-paywall-links. Tap probe: 0 of 60 immediate taps lost (B109: 360 so far, 0 lost). The stress run now also prints a passing round 1's trace, as the baseline a failed round is compared with | this commit |
| B62, B109, B68 (baseline trace) | promptly-ios-stress run 49542480595 (ebdd4a7): flow 14 passed 20 of 20 (60 of 60 stress rounds today, plus every core run since d79e169), the core suite 3 of 3, and 0 of 60 immediate taps lost (B109: 420, 0 lost). Round 1's trace is the baseline for a passing link: app inactive when iOS shows the alert, active again on Open, `url export` reaches JS 2.5 s later, the export sheet's native transition starts 0.24 s after that and ends 0.46 s later. The `state` lines showed only `__root` (expo-router's root container), so the stack list was missing; `describeRoutes` now steps into the nested stack (test fails without it). promptly-ci on c6e16f5 and ebdd4a7: every job green, 167 trace lines each in the iOS core run, all 6 iOS new flows passed (3 runs in a row since c795861's Safari timeout) | this commit |
| B86 (iOS large text) | Reviewed (simulator, not a phone): the iOS AX5 tour (Dynamic Type accessibility-extra-extra-extra-large, the simulator confirmed the size; the app caps text at 1.8x) passed with 7 of 7 shots on ebdd4a7 (ios-e2e job 152549974216). No control is cut off or overlaps another. Long text scrolls rather than clipping: the onboarding body scrolls above the fixed Get started bar, the Setup tip card scrolls under the fixed Open camera bar, the paywall's renewal terms scroll below Restore purchases, and a long editor title ends in an ellipsis. The Create sheet, Home and Settings fit with no truncation. With the Android 2.0 tour this closes B86's CI part; clipping on a real phone is still not checked | — |
| B49 (iPad flow 20) | Done: promoted to gating as gate `ipad-flow20` in ios-e2e.sh. Both orientations passed on 9 ios-e2e runs in a row (acc191c to ebdd4a7; run IDs in `docs/plans/2026-12-13-e2e-gating-tally.md`), and ebdd4a7's 20-*.png shots were reviewed in both orientations. No retry; a missing iPad simulator now fails the gate. Two small fixes from the review: a failed Restore on the paywall and in Settings › Subscription says "We couldn’t check your purchases right now" (it repeated "Purchases aren’t available right now" under the same line on the offline paywall), and the record screen's rotate hint says "device" instead of "phone" (shown on iPad). Tests fail without each change. Simulator only | this commit |
| Play screenshots (en) | Closed (emulator): since the two failures on bd4c6fd, frame-play produced 5 of 5 English and 5 of 5 Hebrew raw shots on all 18 runs that reached the store flows (1e3d97a to ebdd4a7). The one failed frame-play in that span (33429ed, run 49388180015) stopped at downloading the promptly-android-e2e artifact, before any flow ran. The cause of the bd4c6fd launch failure was not found; the diagnostics the step prints on a failure stay in place | — |
| B69, B85, B86, B99 (status sweep) | B69 done: retake and delete (flow 13-take-retake-delete) are in the Android gate `new-flows` and pass on iOS (non-gating), and iOS's no-camera record path (Record shows the camera notice and Try again, Close returns) is in the gate `ipad-flow20`. B85 done for review (row above); the weaker contrast of white prompter text over a bright scene was seen on the emulator only and needs a phone. B86 done for CI: Android 2.0 and iOS AX5 tours reviewed; a phone is not checked. B99 done: the open sub-items were already in the code (Settings asks before a teleprompter reset, the permission screen names the permission, a speed change during a take is saved when recording stops, Regenerate asks before dropping unsaved caption edits, and Captions shows a loading state instead of a dead Generate button) | — |
| 06-paywall-links timeout (measuring) | The failure on 49494579317 was Safari's first launch taking over the flow's 15 s; passing runs never printed how long that step took, so there was no data to set a measured timeout. `print-e2e-diagnostics.sh` now prints `=== NEAR-TIMEOUT <took> of <limit>` for every non-optional wait or scroll that used half its timeout or more (passed flows too), and a new `--timings-only` mode prints just these lines and SLOW-TAP after the new flows pass on iOS and Android (core runs already printed SLOW-TAP every time and now get NEAR-TIMEOUT too). The step format (`"timeout": "8000"`, `"optional"` beside it) was checked against a real CI printout. No timeout changed yet: change one only after these lines show its measured times | this commit |
| B45 follow-up (camera 05, Hebrew 06) | Done: both left the tally's "Not promoted" list. Camera flow 05 export (with the B47 SRT step) is gate `camera-05-export` on Android: first-try PASS in all 26 runs since the results table exists (bbe6db2), and no retry or failure line since 7e1d525. Hebrew 06 paywall (with the B48 Terms, Privacy and Manage subscription steps) is gate `hebrew-06-paywall` on Android (33 of 33) and iOS (15 of 15) since 7e1d525. Run IDs in `docs/plans/2026-12-13-e2e-gating-tally.md`; tests fail without the change. Emulator and simulator only | this commit |
| CI: apt stalls (android-e2e out of time) | Cause found: android-e2e ran out of its 60 minutes on 3a66984 (run 49575747265) and 191a219 (run 49580891855), both while taking the Hebrew Play screenshots, because the "Install host tools" step (apt: ImageMagick, ffmpeg) took 1113 s and 1237 s, silent while it waited on the Ubuntu mirror; it normally takes 10-45 s (4 stalls in about 120 installs: 459, 506, 1113, 1237 s). The flows themselves take 49-51 minutes. frame-play then failed on both only because android-e2e left no artifact. Fixed without raising any timeout: `.github/scripts/host-tools.sh start` runs the install in the background from the job's start, and each script waits (`host-tools.sh wait`, never failing on its own) right before its first use of a tool: android-e2e after the core flows (about 25 minutes in; at most 300 s, the job's spare time), android-e2e-extra before B108 (120 s) and B54 (900 s), android-e2e-wide before its diagnostics. A tool still missing fails the check that needs it, as before. Tests: `hostTools.test.js` (fake apt; start returns at once while apt runs, the waits come before every use). Not yet proven on CI | this commit |
| B109 | Evidence: promptly-ios-stress run 49575765083 (dispatched, taps only, app from 3a66984): 330 immediate taps, 0 lost (110 each on Home's settings, Create › Blank and onboarding Start; 44 min, 58 min and 51 min). Total so far 750 immediate taps, 0 lost (B109 wants 1,500). A run of 110 rounds per target used 154 of the job's 180 minutes, so the rest goes in runs of 84 rounds (252 taps) | — |
| 06-paywall-links (iOS) | Cause found, fix in this commit, not yet proven on CI. CI on 4829db7 (run 49600704394) and 6171cf5 (run 49601729279) was green on every job, with all 13 Android gates and all 6 iOS gates passing (camera-05-export, hebrew-06-paywall and ipad-flow20 on their first gating runs). The background host-tools install worked: 16–68 s, 0 s waited. The iOS new flows failed on 6171cf5 in 06-paywall-links, which resets their run of passes (4 in a row before it). The new timing lines show why: `notVisible paywall-title` ended at 15.1 s of 15, so Safari took the whole wait to cover the app. Then `launchApp` took 13.4 s, and `visible paywall-privacy` ran 33.6 s against its 15 s limit before failing. The failure screenshot and the last view hierarchy both show the paywall fully on screen with Privacy Policy visible, so the simulator was too slow to answer during the wait, and the app was fine. This is the same cause as c795861 (run 49494579317). No earlier flow in the job opens Safari, so this flow always paid for Safari's first launch. Fix: `ios-e2e.sh` opens the app's terms page in Safari once before the new flows, waits 15 s, closes Safari and prints how long that took. No flow timeout changed and nothing retries. A test pins the order and the flow's 15 s waits, and it fails on the old script | this commit |
| B109 | Evidence: promptly-ios-stress run 49611431807 (dispatched, taps only, 84 rounds per target): 252 immediate taps, 0 lost (84 each on Home's settings, Create › Blank and onboarding Start; 33, 44 and 42 min), 0 lost in every time bucket. Total so far 1,002 immediate taps, 0 lost (B109 wants 1,500). Run 49639184633 dispatched with the same inputs | — |
| 06-paywall-links (iOS), CI on faf6248 | First proof of the Safari warm-up: promptly-ci run 49633981765 green on every job (js, android, ios-build, ios-e2e, android-e2e, extra, both wide, frame-play). iOS printed `Safari warm-up: 23s`, then all 3 iOS new flows passed, 06-paywall-links included. `--timings-only` printed no NEAR-TIMEOUT line, so none of its waits used half its timeout, against 101% and 224% on 6171cf5. All 6 iOS gates and all 13 Android gates passed, and host tools were ready after 65 s with 0 s waited. The iOS new flows are at 1 pass since the 6171cf5 reset; they need 5 in a row before promotion | — |
| B109 | Evidence: promptly-ios-stress run 49639184633 (app from faf6248, 84 rounds per target): 252 immediate taps, 0 lost (settings 32 min, Create › Blank 56 min, onboarding Start 37 min; 0 in every time bucket). Total so far 1,254 immediate taps, 0 lost (B109 wants 1,500); run 49666128222 dispatched with the same inputs. Two re-runs of the faf6248 ios-e2e job (attempts 2 and 3, to count the iOS new flows' passes) never started: GitHub reported "The job was not acquired by Runner of type hosted even after multiple attempts" (macOS arm64 capacity), with 0 steps run. Attempt 4 is queued | — |
| B109 | Closed without a cause: the lost tap did not reproduce. promptly-ios-stress run 49666128222 (app from faf6248, 84 rounds per target): 252 immediate taps, 0 lost (24, 37 and 30 min). Total: 1,506 immediate taps on Home's settings, Create › Blank and onboarding Start across the promptly-ios-stress runs since bd4c6fd (420 up to run 49542480595, then 330 + 252 + 252 + 252 in runs 49575765083, 49611431807, 49639184633 and 49666128222), 0 lost and 0 in every time bucket. Zero in 1,506 puts the per-tap loss rate under these conditions below 0.2% at 95% confidence (1 − 0.05^(1/1506)). No cause is proven, and that is recorded in QUALITY_CHECKLIST's e2e row. The probe and the SLOW-TAP flag stay, so a new lost tap in a core run is printed with its timings and shots. Simulator only, not a phone | — |
| CI on 0586205 (dispatched) | promptly-ci run 49684191363: every job green. The faf6248 ios-e2e re-runs (attempts 2–4) and the first dispatched run 49668944089 never got a macOS runner ("not acquired by Runner of type hosted", 0 steps); this run did. All 6 iOS gates, all 13 Android gates and all 6 iOS new flows passed, so the iOS new flows are at 2 in a row (faf6248, 0586205) and need 3 more. The Safari warm-up took 34 s. 06-paywall-links passed, but `notVisible paywall-title` (Safari covering the app after the Terms tap) took 11.4 s of 15 (76%), and the return to the paywall took 7.6 s of 15. On faf6248 neither reached half its limit, so Safari's open time on a warmed simulator ranges from under 7.5 s to 11.4 s across these two runs. No timeout changed: the next runs' NEAR-TIMEOUT lines decide whether 15 s is enough. Android flow 13's scrolls took 13.5 and 10.0 s of 20 | — |
| CI on 9fa372a (dispatched); Safari warm-up change | promptly-ci run 49701110166: every job green, all 6 iOS and 13 Android gates passed, and all 6 iOS new flows passed, so they are at 3 in a row. 06-paywall-links' Terms step (Safari covering the app) took 12.9 s of 15 (86%), after 11.4 s on 0586205. Its Privacy step stayed under 7.5 s in all three runs since the warm-up. The difference: the warm-up closed Safari, so the Terms tap started it from cold again, while the Privacy tap found Safari already running. `ios-e2e.sh` now leaves Safari running after the warm-up. 06-paywall-links already left Safari running for every later flow and tour, so this adds no new state. No timeout changed. The test now fails if Safari is closed between the warm-up and the new flows | this commit |
| CI on cb3142d; ios-e2e job timeout; Safari warm-up reverted | promptly-ci run 49714932597: every Android job and frame-play green. ios-e2e passed every flow and gate, so the iOS new flows are at 4 in a row, but the job ended `cancelled` at 105.4 min against its 105-min limit, after the flows step took 104.1 min. A 2-agent workflow (analysis plus adversarial check) over 15 ios-e2e logs on runner image macos-26-arm64 20261207.0551.1 found a slow runner, not the Safari change. Jobs took 76.3–105.4 min (median 83.2), and d79e169, with no warm-up at all, took 104.4. cb3142d was 1.2–1.3x slower in every section, before Safari is ever opened (simulator boot-status wait 116 s against 29–69 s) and after the Hebrew reboot. Fix: the ios-e2e job timeout is now 120 min (1.14x the slowest run), a hang guard and not a check. No flow wait changed. Safari: with Safari left running, the Terms wait took 25.5 s, 1 run on a slow runner. That proves nothing either way, but it refutes cb3142d's reasoning, so the warm-up is back to the measured variant: open the terms page, then close Safari (3 of 3 passed, at most 12.9 s of 15). The warm-up stays: without it the flow failed 2 of 11 runs at Safari's first launch (c795861 at 22.3 s, with Safari's start page 0% loaded; 6171cf5). Tests pin the 120-min timeout and the open-then-close order. Not done (proposed): run the Hebrew core flows in one Maestro run, saving 1.6–2.6 min; a stress-job sample of 06-paywall-links per warm-up variant | this commit |
| CI on 1eb68dc | promptly-ci run 49734561006: every job green, and ios-e2e took 83 min against the new 120. All 6 iOS and 13 Android gates passed. All 6 iOS new flows passed, 5 in a row for the group (faf6248, 0586205, 9fa372a, cb3142d, 1eb68dc). Only 4 of those ran today's warm-up (open, then close Safari); cb3142d left Safari running, so promotion waits for one more run with the same setup. The Safari warm-up took 28 s, and the Terms wait stayed under 7.5 s. Flow by flow, over the 12 saved ios-e2e logs from c795861 to 1eb68dc, 01, 02, 12, 13 and 14-not-found passed all 12. 06-paywall-links passed 10: it failed c795861 and 6171cf5, both without the warm-up, and has passed 5 of 5 with it. Run 49749160721 dispatched | — |
| js job red on 1eb68dc (run 49749160721) | My own test was flaky: hostTools.test.js expected `waited 0s here`, but `waited` is the difference of two `date +%s` readings, so it reads 1 s when they straddle a second boundary. I reproduced that locally with a fake `date` that steps by 1, which printed `waited 1s`. The test now accepts 0 or 1 s, still proving no 5 s poll ran, and keeps `install took 0s` exact. Every other job in the run was green or still running | this commit |
| B45 iOS new flows (promoted, minus 06) | The ios-e2e re-run on 1eb68dc (run 49749160721) passed every flow and gate in 106.7 min, inside the new 120-min limit; the old 105 would have cancelled it. The iOS new flows passed 6 in a row, so they now gate as `new-flows`, except 06-paywall-links. Its Terms wait took 13.3 s of 15, the third run of six above 75% of its limit, and the time is Safari's, not the app's. The new `.github/scripts/junit-gate.py` reads the JUnit report flow by flow: every flow tagged `new` that the workspace runs must pass, and a missing report or testcase fails the gate. Flows named with `--non-gating` are printed but do not decide it, and a stale name prints a warning. ios-e2e.sh writes `e2e-ios/gates/new-flows` from it after the step, pass or fail, and with no tagged flows the gate is 0, as on Android. Tests: 10 new in junitGate.test.js; the iOS GATES and wording tests are updated. Tally, Maestro README, the 06 header and android-e2e.sh's comment are updated. Not yet run on CI | this commit |
| B45 iOS new flows: review follow-up | A 2-agent review of e063361 found no defect in the gate. It checked junit names and statuses against Maestro cli-2.13.0's source, the YAML parsing of the real flows, the shell wiring and the summary table. Fixed from it: (1) the evidence count is 12 saved runs from c795861 to 1eb68dc's re-run, not 13, because d79e169 is older. (2) The 06-paywall-links wording now gives all its slow runs: with open-then-close it passed 5 of 5, and its Terms step was slow in 4 (11.4, 12.9 and 13.3 s of 15, and a 17.8 s tap); with Safari left running it passed once, at 25.5 s. (3) The headers of the 5 gated flows no longer say non-gating. (4) `junit-gate.py` counts a testcase as PASS only with no failure, error or skipped element and a status of empty, SUCCESS or WARNING, so CANCELED or STOPPED fail. It also leaves out flows carrying a config `excludeTags` tag, which never run. (5) The tests pin the exact six-flow list and cover the status values, tags after `---` and excluded tags; 4 of them fail on e063361's script | this commit |
| CI on 60c82d3 (first run of iOS gate new-flows) | promptly-ci run 49773486685: every job green, and ios-e2e took 85 min. The new gate printed one line per flow: 01, 02, 12, 13 and 14-not-found `PASS (gating)`, 06-paywall-links `PASS (non-gating)`, then `new-flows: PASS` next to the 6 other iOS gates. 06's Terms wait took 16.9 s against its 15 s limit and still completed, the slowest yet with the open-then-close warm-up, so leaving it non-gating was right. One slow tap, not lost: 12-licenses-diagnostics' `home-settings` tap took 23.2 s (step 51) | — |
| B108 | Done (review; simulator and emulator, not a phone): the icon shots of promptly-ci run 49773486685 (60c82d3) were decoded from the log SHOT blocks (ios-e2e job 153348175952: `b108-ios-home-light/dark`; android-e2e-extra job 153349778564: home, app drawer and the 3x icon crop, light and dark; the extra job printed `B108 launcher icon: PASS`). Promptly is on page 1 of the iOS home screen; the mark (three lines, the middle one white with a red dot) is centred, inside the Android adaptive-icon circle and legible on light and dark backgrounds. iOS shows the same icon in dark mode (no dark or tinted variant; optional on iOS). No follow-up needed for launch; QUALITY_CHECKLIST Store readiness updated | this commit |
| DOC-TRUTH, DOC-SC, B108 (night of 12-17/18, list `autonomous-backlog-2026-12-18.md`) | Docs only: the 12-14 Status rows were moved into time order (a91e2f0); QUALITY_CHECKLIST Store readiness now records the B108 icon review and the support channel (the founder's address; page not live); ai-proxy.md records App Attest as MISSING on run 49773486685; the offline/upgrade script headers give the record of runs 49176160130 and 49214478764. store-compliance-checklist B2 (GAP, F10), B3 (DONE), B4 (DECISION, F10), D1 (DONE in app), and a 12-18 recheck of A8/C1/E5: main is still b4c5b02 and the privacy page on main returns 404 (98e08f4) | a91e2f0, 98e08f4 |
| N1, N10, C9, N2, N9, IOS-GATES, N7, N5, N8 (one batch, 6-agent workflow plus a 2-agent second review) | Implemented in 1ac6c46 and 7286404: android-e2e-extra writes 8 gate files (b51-camera, b51-media, b53-backup, b54-killed, b55-overlay, b56-import-txt/-md/-backup) and its job-level continue-on-error is gone; both B121 backup-manifest steps gate; api35 gates on its core suite and header check; the dark/large-text tours and the cold start moved from android-e2e to android-e2e-extra under a shared time budget with `timeout -k 20`; iOS gates hebrew-07 (one retry kept, a retry pass prints a warning), selftest-report (an unfinished report fails) and selftest-host-check (when ffmpeg is present); the iOS Hebrew core flows 01/06/10/15 run in one Maestro run with a JUnit gate each; 06-paywall-links waits 35 s for Safari on iOS (`BROWSER_WAIT_MS`, still non-gating); 02 editor-body 10→20 s and 13's scrolls 30 s, from measured times. 2470 then 2483 app tests | 1ac6c46, 7286404 |
| CI on 1ac6c46 (first run of the batch) | promptly-ci run 50210873953: every job green. android-e2e-extra (job 154862654913, 29 min of 45): all 8 gates PASS; B107 PASS; B87 0 unlabeled; dark, large-text 1.3 and 2.0 tours 7 of 7 shots each; cold start median 1416 ms (emulator, not a phone). android-e2e (job 154862655004) took 43 min, down from 52 on 60c82d3 (then 44 and 48 min on the next two runs). api35 (job 154862654970): `core suite on API 35: PASS`, `header below the status bar (API 35): PASS` (home-settings top 149 px, status bar bottom 63 px). ios-e2e (job 154863749503, 80 min of 120): all 10 iOS gates PASS (selftest-flow16, selftest-report, new-flows, hebrew-07, hebrew-01-first-run, hebrew-06-paywall, hebrew-10-ai-hidden, hebrew-15-settings-persist, ipad-flow20, selftest-host-check). 06-paywall-links passed (non-gating) with no NEAR-TIMEOUT line on its 35 s Safari waits (each under 17.5 s: N5 run 1 of 5-6); 02 editor-body under 10 s of 20. The C9 step (report-only on this commit) listed 14 permissions and flagged WAKE_LOCK, USE_BIOMETRIC, USE_FINGERPRINT and BIND_GET_INSTALL_REFERRER_SERVICE as unexpected; none is AD_ID, READ_MEDIA_* or FOREGROUND_SERVICE_* | — |
| C9 (gating) | 340bea2: the expected set is the 14 permissions of run 50210873953 and the step gates. Its blame lines on run 50214917761 (android job 154868190789) name the sources: WAKE_LOCK from androidx.media3:media3-exoplayer 1.11.1 (expo-video), USE_BIOMETRIC/USE_FINGERPRINT from androidx.biometric 1.1.0 (expo-secure-store); the step printed `Android permissions match the expected set`. No AD_ID is merged, so the Play answer can be 'no advertising ID' (F8) | 340bea2, 6bcd674 |
| B101 (N12) | Done: promptly-store-screenshots run 50213677103 (dispatched, intl, no rebuild, 340bea2): the app job logged `Simulator app: promptly-ios-sim-app from promptly-ci run 50213615971`, build-app was skipped, the en screenshots job passed and compare-apps passed. The intl jobs were still running when this row was written | — |
| CI on 340bea2 | promptly-ci run 50213615971: every Android job, js, ios-build and frame-play green. Its ios-e2e was still waiting for run 50210873953's ios-e2e and was replaced by cb0c060's (`Canceling since a higher priority waiting request ... exists`, 0 steps run); not a failure | — |
| VF-E2E | First result, promptly-ci run 50214917761 (cb0c060), android-e2e-extra job 154875955211: `VF-E2E Voice Follow take: PASS`: the `_av.mp4` take was saved with an audio and a video stream (25.5 s), the status pill was on screen, then the emulator's recognizer stopped (`speech language-not-supported`) and the app showed its 'Voice Follow stopped, and sound is no longer being recorded' notice; the take screen said the microphone was interrupted. That is the designed fallback, on an emulator without speech; nothing here says recognition works. The PASS line now names a recognizer stop (6bcd674). The same run's js job was red: my test helper for 'ffprobe not installed' linked a dangling host program twice (EEXIST); fixed in 8759c3b | cb0c060, 8759c3b, 6bcd674 |
| N13 (upgrade record) | promptly-upgrade runs 50206163005 (dispatched; APKs from 49770923292 then 49773486685) and 50210873921 (push, 1ac6c46): upgrade PASS in both, offline 4 of 4 in the dispatched one. With runs 49176160130 and 49214478764 that is 4 upgrade passes in 4 runs, every run of the workflow so far | — |
| B62 | Closed without a proven cause: promptly-ios-stress run 50206160131 (dispatched, flow 14 only, 60 rounds, 1 h 52 min) passed flow 14 60 of 60, after 60 of 60 in the stress runs up to 49542480595, and every gating iOS core run since d79e169 passed flow 14 (the last failures: 2 of 20 in stress run 49437208539 on 9d6392b, iOS's 'Open in "Promptly"?' alert arriving very late, and core-run failures on acc191c and d79e169). Zero in 120 isolated rounds puts the per-round failure rate under these conditions below 2.5% at 95% confidence (1 − 0.05^(1/120)). The temporary [navtrace] code is removed (navTrace.ts, NavTrace.tsx, their tests, the `_layout.tsx` wiring, ios-navtrace.sh and its calls in ios-stress.sh and ios-e2e.sh; `_layout.tsx` and ios-stress.sh are byte-identical to before it was added); a test fails if any CI script mentions navtrace again. Flow 14 stays in the gating core run, so a new late sheet still fails CI with its link log. Simulator only, not a phone. Note: 711053a carried the deletions without the edits (a staging mix-up) and does not build; the next commit completes it | 711053a, this commit |
| B104, B87-ios | Implemented, not run yet (3-agent workflow: implement, adversarial review, fix; 2492 app tests). promptly-ios-stress gets a report-only part 0 (input `extras`, default `startup a11y`; a step that fails or is killed only prints a warning, and the job's exit code is unchanged). B104: the app logs one constant line, `[startup] first-render`, when the root layout first renders (`src/services/startupMarker.ts`; no data in it); `startup-ios.sh` terminates and launches the app 5 times and prints `iOS cold start median: N ms (simulator, not a phone)`, or INCONCLUSIVE with its reason (an app built before the marker gives INCONCLUSIVE). B87-ios: `a11y-hierarchy-ios.sh` runs the same `.maestro/a11y` flows and counts, per screen, leaf elements with a test id and no label. Maestro 2.13.0's iOS hierarchy has no clickable flag or class, so this is an approximation, said so in the output; Record is dumped without a camera (`record-no-camera`). GNU `timeout` is not on macOS, so `run-capped.sh` bounds each call (TERM, then KILL, exit 124). Not in ios-e2e. Cost: about 6-9 min of the stress job's 145-min deadline, so a slow night skips its last core-suite round more often; revisit the default after the first measured times | this commit |
| B104 (first result) | promptly-ios-stress run 50232226663 (dispatched: extras `startup` only, no probe, core suite or flow 14; app from promptly-ci run 50229916368 on c05e977, the first build with the marker), job 154924730421: `iOS cold start median: 4460 ms (simulator, not a phone)`, runs 2959, 3061, 33608, 5356 and 4460 ms, first-render line seen 5 of 5. Run 3 is an outlier (33.6 s) with no cause read yet; the median absorbs one. This times `simctl launch` to the root layout's first render on a CI simulator, so it is not comparable to Android's `am start -W` 1416 ms (activity displayed, emulator) and says nothing about a phone. B87-ios's first result comes from the push run on c05e977 (50229916444) | — |
| CI on cb0c060 (iOS) | promptly-ci run 50214917761, ios-e2e job 154880569027 (85 min of 120): all 10 iOS gates PASS again; 06-paywall-links PASS (non-gating) with no NEAR-TIMEOUT on its 35 s Safari waits (N5: 2 of 5-6). One editor-body wait with a 10 s limit (step 125 of a later flow, not 02-script-crud's, which is 20 s now) took 5.2 s (52%): watch, no change. Every Android job of this run was green; its js job was the test-helper red fixed in 8759c3b (green on run 50224187519). 711053a's js job is red by construction (it carried the navtrace deletions without the edits); 9de22aa completes it | — |
| CI on c05e977 (B104 marker, a11y/record.yaml) and 9de22aa | promptly-ci run 50229916368 (c05e977): every job green, ios-e2e 79 min with all 10 iOS gates PASS and no NEAR-TIMEOUT line (N5: 3 of 5-6), android-e2e-extra 34 min, android-e2e 43 min. Run 50225446564 (9de22aa, the navtrace removal): Android gate `hebrew-01-first-run` FAILED (android-e2e job 154913540652): after the clear-state launch in Hebrew, the app stayed on its splash screen (failure screenshot decoded from the log) until `launch.yaml`'s waits ran out (15 s + 90 s); no crash line, and the next Hebrew flows (06, 10, 15) launched normally. The app does not hold the splash (no `preventAutoHideAsync`), so for about 90 s no React view was drawn: either JS did not run or the process stalled. Same code passed on c05e977 and the earlier runs tonight (1 failure in 7 Android runs); the removed lines were a log call, so the removal is not a plausible cause. Cause unknown: the log had no logcat for that window. `hebrew-android.sh` now prints the failing steps and the live logcat's app-start, JS and ANR lines when a Hebrew core flow fails (no retry added). Open as a possible first-launch hang (NEW-splash): watch every run; if it recurs, read those lines before any fix | this commit |
| B87-ios (first run: no result, now off by default); stress on c05e977 | promptly-ios-stress push run 50229916444 (job 154917251801, 148 of 180 min; app from 9de22aa's run 50225446564, so the cold start was INCONCLUSIVE as expected: no marker in that build). B87-ios: Home's navigation flow passed, then `maestro hierarchy` hung and was killed at its cap; the step used its 480 s budget (641 s with the data reset, which also failed), dumped nothing, and the tap probe right after it failed its first pair (settings immediate: exit 1, 0 tap steps). The other 4 probe pairs lost 0 of 80 taps; flow 14 passed 16 of 16 (rounds 17-20 and all 3 core-suite rounds skipped by the time budget). So the sweep cost the job its core-suite tally and broke one probe pair: its default is now off (extras default `startup`; dispatch `startup a11y` to try it). Why `maestro hierarchy` hangs on the iOS simulator after a flow is not known yet (one guess: it opens a second driver session) | this commit |
| CI on ca13d89 and 95796e7 | promptly-ci run 50248722352 (ca13d89, the Hebrew logcat diagnostics): every job green; Android Hebrew 01 passed (no splash hang this time); ios-e2e (job 154986738600, 87 min) all 10 iOS gates PASS; 06-paywall-links' 35 s Safari waits had no NEAR-TIMEOUT (N5: 4 of 5-6), but its 15 s return wait (step 31, `paywall-privacy`) took 8.4 s, after 11.5 s on 1ac6c46: that wait must be weighed before 06 is promoted (tally updated). Run 50261914063 (95796e7): js, android, ios-build and every Android e2e job green; its ios-e2e never got a macOS runner ('not acquired by Runner of type hosted', 0 steps; GitHub noted macOS arm64 capacity limits), so the failed job was re-run once | — |
| CI on 95796e7 (iOS re-run) and stress with the new default | promptly-ci run 50261914063 attempt 2, ios-e2e job 155075460488 (83 min): all 10 iOS gates PASS; 06-paywall-links had no NEAR-TIMEOUT on its 35 s waits or its 15 s return wait (N5: 5 of 5-6; one more run, then weigh the return wait as the tally says). One wait to watch, no change: 01-first-run's 10 s wait for `home-script-item` (step 44) took 8.1 s (81%), the first time it passed half its limit in tonight's 5 iOS runs. promptly-ios-stress push run 50261914008 (job 155022445214, 145 of 180 min; extras `startup` only; app from ca13d89's run 50248722352): `iOS cold start median: 3138 ms (simulator, not a phone)` (runs 5613, 3863, 2934, 3138, 2637 ms; with run 50232226663's 4460 ms, the two medians so far are 3.1 and 4.5 s); tap probe 0 of 100 lost (0 in every time bucket); flow 14 20 of 20 (B62 stays closed); core suite 3 of 3 rounds passed, so with the a11y sweep off the job has its full tally again | — |
| Bug hunt (4-area review workflow, 2026-12-20) | A review of the diff since bbacaffb in recording/captions, scripts/storage, voice/teleprompter and startup/settings/i18n, each finding checked by a second agent. 4 confirmed, 4 refuted. Fixed in 269f746, each with a test that fails without the fix: (1) medium: the editor's B100 discard soft-deleted ANY older empty auto-titled script on open + Back (an emptied script, a starred one, one with takes); now only a script on its first open since it was made, never saved since, not starred, without takes and not filed into a folder on this visit; (2) low: Takes storage sizes showed '12.5 MB' in de/fr/es/pt, now a shared `formatDecimal` (also used by the captions shift readout); (3) low: a long CJK line could cut an `*emphasis*` mark that ends exactly at the 600-char chunk limit (fuzzed 4,000 random lines after the fix: no mark split); (4) low: a failed first read of the diagnostics log counted as empty, so the next save overwrote earlier launches' entries; it is retried now. Splash (NEW-splash): the review traced the first-launch JS path and found nothing that holds the native splash; still open, diagnostics from ca13d89 stay. Jest 2514/2514 (176 suites) locally. | 269f746 |
| N13 (upgrade path gating) | promptly-upgrade run 50626955846 (old APK 49773486685 on 60c82d3, new 50261914063 on 95796e7): upgrade PASS, offline 4 passed / 0 failed. That is 5 of 5 upgrade PASS (49176160130, 49214478764, 50206163005, 50210873921, 50626955846). Moved into promptly-ci as the `android-upgrade` job: older APK = newest non-expired test APK of an EARLIER run (new PICK_BEFORE_RUN in pick-artifact-run.sh) from another commit; gates on the upgrade path, offline pass a warning; with no older APK it says so and passes. promptly-upgrade.yml stays for hand-picked pairs (push trigger removed). CI: `android-upgrade` passed on cba159f (run 50629623545) and cd453aa (run 50629984038). | cba159f |
| N15 (Node 20 actions) | All pinned actions moved to the lowest Node 24 major, still SHA-pinned: checkout v5.1.0, cache v5.1.0, upload-artifact v6.0.0, download-artifact v7.0.0, setup-node v5.0.0, setup-java v5.7.0, setup-gradle v5.0.2 (release notes checked: only the runtime changes for our use; every download is by name). CI on cd453aa (run 50629984038): 0 Node 20 deprecation annotations on every finished job; frame-play/artifact steps unchanged by download-artifact v7. | cd453aa |
| B87-ios validation (run-capped fix) | promptly-ios-stress run 50627586341 (extras=a11y only, 0513c41): the flows now run (home and setup reached; before 0513c41 they hung), but `maestro hierarchy` on Setup hung until the 480 s budget ran out, so setup, record-no-camera and settings have no result. Home: 11 candidates, 1 flagged: `first-run-checklist`, a plain container View (no onPress), so most likely a false positive of the iOS leaf rule (Maestro's iOS dump can cut deep trees short), not a missing label. Stays OFF by default; Android B87 (real clickable flag) remains the label check. The 'Terminated' text in the warning is bash noting the killed command (cosmetic). | — |
| Bug hunt round 2 (4-area review workflow, 2026-12-20) | purchases, export/backup, AI server/client, home/onboarding; each finding checked by a second agent, 3 refuted. Fixed, each with a test that fails without the fix: (1) HIGH, server: a refused or max_tokens-cut reply made `messages.parse()` throw a plain error, mapped to `upstream` with no usage, so the 502 kept the charge and the spend reservation was never settled; now `messages.create()` checks stop_reason first and parses itself, refusal -> refused and cut-off/invalid -> bad_output, both with the billed usage (82a68a5); (2) a lifetime owner whose subscription still renews had no Manage button: it shows now with a notice; Manage on Android opens Play's subscriptions page (it threw); (3) the paywall and Subscription screen offered a purchase on a device where Pro unlocks nothing (no Voice Follow, AI off); (4) backup import now runs in one exclusive SQLite transaction (a failure part way stored half a backup) and ignores a second tap; (5) Studio edit tools sent the platform/tone of other tools; a saved Studio draft now completes the first-script step; an abort before fetch is honoured; (6) timing and self-test files were written with an unawaited async write (errors lost); (7) export: Cancel stayed visible during the Photos save after burn-in and could not stop it (b4ee8d9); (8) Create > Blank and Library + ticked "Write a script" for an empty script the editor then discards; now ticked on the first save with text or a typed title (b4ee8d9); (9) iOS integrity: after a reinstall the Keychain names an App Attest key that no longer exists; the request now attests a new key and asserts once more instead of going out without headers (matters once INTEGRITY_MODE enforces). Known limitation, not fixed: expo-sharing resolves when the share sheet is dismissed, so a dismissed share counts as an export (`export_completed`, first-export step); no API tells the two apart. | 82a68a5, b4ee8d9, this commit |
| N5 decision (06-paywall-links on iOS) | Gating since 2026-12-20: 6 of 6 ios-e2e runs in a row (the last, run 50627577671 on 0513c41) with both 35 s Safari waits under half and the flow passing. `--non-gating 06-paywall-links` is dropped from ios-e2e.sh; the script tests and docs/plans/2026-12-13-e2e-gating-tally.md say so. The 15 s return wait (step 31) took 11.5 s and 8.4 s in two of the six and stays visible in the --timings-only lines; no timeout was changed. Simulator only. |
| CI on cd453aa, d9a16fc and 2a150a4 (resolved, see the end of this row) | (1) ios-e2e on cd453aa (run 50629984038, job 156232675711) FAILED the gating core flow 01-first-run: step 21 waited 20.8 s of 15 s for `home-create` after a 14.1 s tap on `onboarding-start`, yet the view hierarchy dumped right after the failure shows `home-create` on screen. It was the job's first flow on a freshly booted simulator (the launch check before it waited 1:39 on "System App"); in the same job 01-first-run passed later in the Hebrew run, as did hebrew-01-first-run, and it passed in every earlier ios-e2e run. No app change since 0513c41 touches onboarding or Home (269f746's diagnostics-log retry adds no wait). One failure, so no timeout was changed; the next ios-e2e runs decide. (2) The android job FAILED on d9a16fc (run 50634421692, job 156240347469) and again on 2a150a4 (run 50647695342) before compiling anything: Gradle could not resolve plugin `org.gradle.toolchains.foojay-resolver-convention` 1.0.0 (declared by node_modules/@react-native/gradle-plugin/settings.gradle.kts) from the Gradle Plugin Portal. The same build passed at 13:56 on b4ee8d9 with the same Gradle setup and an empty Gradle cache in both; the plugin's POM, module and jar all download (HTTP 200) from this cloud session. So it is the runner's access to the portal, not the code; every job after android was skipped, so those commits have no Android e2e result yet.  Resolution: (1) did not recur: ios-e2e passed on d9a16fc (job 156258121984, 01-first-run passed twice) and on 2a150a4 (job 156287273416, 01-first-run PASS gating), so it stays a one-off with no change. (2) was the portal: one workflow_dispatch run on e25aa95 (same code as 2a150a4 plus docs; run 50653195381) built Android and passed every Android job: android, android-upgrade, android-e2e, android-e2e-extra, both android-e2e-wide and frame-play. And the first ios-e2e with 06-paywall-links gating (2a150a4) printed `06-paywall-links: PASS (gating)` (1m 13s). |
| B101 and B104 records (scout, 2026-12-20) | B101: promptly-store-screenshots run 50213677103 finished green on every job, including the intl iphone and ipad jobs and frame, which row 123 left running (build-app skipped, so the CI simulator app was reused); push run 50629983988 on cd453aa was green on every job too. B104: a third report-only iOS cold-start median, 2720 ms (push stress run 50629984010, job 156226348072; simulator, not a phone), after 4460 ms and 3138 ms. No gate by design. N6 (stress sample of 06-paywall-links) is dropped: N5 closed the question it was for. |
| Bug hunt round 3 (2026-12-20) | Review workflow over the areas the first two rounds did not cover (server quota/integrity, library and takes, AI Studio and monetization, media pipeline), each finding checked by a second agent: 10 findings, 5 confirmed, 2 refuted, 3 uncertain. Fixed, each with a test that fails without the fix: (1) titles, folder names and take notes were cut by UTF-16 unit, so an emoji at the cut left half a surrogate pair that SQLite stores as U+FFFD; the auto title then stopped following the first line and every refocus bumped `updated_at` (new `sliceUnits`); (2) the editor's New folder form stayed open while the folder was stored, so a second tap on Create showed 'already exists' or stored two folders of the same name; it now closes before the first await, as the Library does; (3) a Lifetime owner who used the one-time AI credits got a paywall with nothing to buy that advertised those credits; now a Lifetime-specific message and no paywall; a subscriber who used the month's allowance was sent to a paywall offering only Lifetime (which would swap the monthly allowance for the one-time grant); now a 'renews at the start of next month' message (the server's quota month is the UTC calendar month) and no paywall; only free users still get the paywall (both messages in 7 locales); (4) a hook result with no alternatives had no 'Use this opening' button although it was charged; the hook in `text` now gets one; (5) Android: a part heard without word timing followed by no-speech/speech-timeout was dropped as silence (the 'end' path kept it); both paths now keep the text; (6) HE07-IOS-RETRY: `deviceFacts()` cached the first `isRecognitionAvailable()` answer for the whole process, so a transient "no" (iOS reports SFSpeechRecognizer unavailable for a while, e.g. right after a language change) hid Voice Follow and, since 82a68a5, the Subscription screen's Upgrade button until a restart: the likely cause of iOS Hebrew 07 passing only on its retry on 2a150a4 and e25aa95. A "no" is now probed again, at most every 3 s and only where recognition is read (Voice Follow and captions support; `deviceFacts()` callers such as the record screen and the audio plan keep the cached facts); a "yes" is kept. Whether 07 passes on its first try again is for the next ios-e2e runs. An independent review of these fixes found 6 issues; fixed: the Arabic string used a second-person verb (the file's rule is impersonal), the Hebrew one dropped "לתסריטים", the re-probe ran for every deviceFacts() caller, and the subscriber paywall above. Not changed: promo grants with no expiry are 'lifetime' on the server but 'subscription' in the app (message wording only, no wrong charge), and titles stored with U+FFFD before the fix (pre-launch, no user data exists). Not fixed (uncertain, by design or unreachable today): the free budget share for credit-pack buyers (no credit packs are sold), the unverified-device daily cap not refunded on a 503 (anti-abuse), and an unsaved Studio draft lost on close (a UX choice). |
| B118 report-only burn-in cases (2026-12-20) | Done in code, not yet run on an emulator. The media self-test now adds two report-only cases after the gated burn-in and mux: a Hebrew right-to-left caption (`burnInRtl`) and a word-highlight caption in the `pop` style (`burnInHighlight`). Each has a 30 s limit that cancels the job, and each writes to a fresh file. They print as `REPORT-ONLY ...` lines and never change the PASS/FAIL verdict. On Android CI, `selftest-verify.py` adds two report-only host checks (`host:burnInRtlCaptionsDrawn`, `host:burnInHighlightMoves`: yellow highlight pixels at 0.25 s vs 1.75 s, with the mean x moving by at least 40 px). These always exit 0. Tests: the service order/timeout/stale-file tests, plus a host-check test with an ffmpeg-made positive clip. First emulator run (android-e2e job 156416176293 on 070d8a6, self-test PASS): `REPORT-ONLY PASS burnInRtl` and `burnInHighlight` (both 2043 ms, audio kept); host `burnInRtlCaptionsDrawn` PASS (mean change 33.5 in the caption band against 1.6 in the top band), `burnInHighlightMoves` PASS (296 highlight pixels centred at x 95 at 0.25 s, 346 at x 262 at 1.75 s). Not tested: real devices, iOS (the host checks skip there) | 070d8a6 |
| CI on 0af33ba (round-3 fixes, 2026-12-20) | promptly-ci run 50686338395: every job green (js, android, android-e2e, -extra, -wide api35 and tablet, android-upgrade, ios-build, ios-e2e, frame-play). HE07-IOS-RETRY: iOS Hebrew 07 ran once and passed (ios-e2e job 156407601300); on 2a150a4 and e25aa95 it passed only on its retry. One run is not proof: keep watching the next ios-e2e runs for 'Hebrew flow 07 passed only on its retry'. 06-paywall-links: PASS (gating), the first gating run after N5 on a new commit. NEAR-TIMEOUT watch: one line, android-e2e job 156410649022, 18-best-take's scroll to `take-best` 11.0 s of 20 s (55%); the two runs before stayed under 10 s (no line). The same job had three SLOW-TAP lines (13.8-15.2 s, against 11.5 s on e25aa95), so the emulator was slow this run. Not changed (one point just over half, no blanket timeout raise); raise only if it repeats near the limit | — |
| Bug hunt round 4 (2026-12-20) | Read-only review workflow over six areas no earlier round covered (CI fail-open gates, navigation and deep links, prompter/templates, privacy of analytics and logs, native wrappers, lifecycle races), each finder followed by an adversarial verifier: 9 findings, 7 confirmed, 1 refuted (the Prepare time hint adds a beat per `//` on purpose, tested in marks.test.ts), 1 uncertain but fixed (latent). Privacy and native wrappers: nothing found. Each fix was made in its own worktree with a test that fails without it, then reviewed by a separate agent (all approved): (1) the editor's AI Studio/Versions button and Takes chip, the Takes rows and Home's take card were not single-flight: a double tap opened two Studio modals (the lower one held the old text and could overwrite a newer draft) or two Take screens both playing sound; now `useSingleFlight` like Record; (2) 'Go home' on the not-found screen replaced it with a second Home ([index, index], so Android Back showed Home again); now `router.dismissTo('/')`, with a test on Expo Router's real stack; (3) a Hebrew or Arabic script that opens with a Latin word (a brand, a template blank) was laid out left-to-right on every line; the prompter and the editor now use the dominant script (`majorityDirection`, capped at 2000 letters); caption and burn-in RLM logic unchanged. On Android the first such line still has an LTR base inside the line (RN ignores writingDirection), as before the change; not checked on a device; (4) data loss: after Generate again over stored captions, sending the app to the background autosaved the new captions over the stored, possibly hand-edited ones, with no prompt; Generate again now asks whenever captions are stored on disk (new string in 7 languages); (5) CI: a push touching only docs or store texts started no run, although the js job's tests and storeClaims gate those files; new `promptly-docs-gates.yml` (full Jest and storeClaims, Linux only) and `.github/actions/**` added to promptly-ci's paths. Commits marked [skip ci] skip it too, so docs commits still run those checks locally first; (6) junit-gate read only `  - new` exactly, so a tag with an inline comment or quotes ran under Maestro but was not expected by the gate; now tolerant, and the same for the `new` grep guards. Also added in e9b9ce7: a static Jest check that every Maestro `id:` still exists in the app source; the negative proof (next row) showed it duplicated the existing `src/__tests__/maestroTestIds.test.ts`, so it was removed again and its one extra, expanding `(a|b)` and `(x)?` groups anywhere in an id so each side is checked, moved into the existing test | 9a6aac3..(this push) |
| B45/B66 negative proof (2026-12-20) | b9d84c4 renamed only the export screen's `export-share-video` testID (and its Jest test), leaving .maestro/05-export.yaml unchanged; 842ef53 reverts it (tree identical to 80ca0a4). Done. On b9d84c4 (run 50695615278) android-e2e FAILED only through the gate: job 156441755588 printed `camera-05-export: FAIL (1)` and `promoted e2e group(s) failed or did not run: camera-05-export`, while android-e2e-extra, both -wide jobs and android-upgrade stayed green. The js job on the same commit (job 156432579534) failed about an hour earlier, on the already existing static check `src/__tests__/maestroTestIds.test.ts` (it listed `.maestro/05-export.yaml: export-share-video`). After the revert, android-e2e was green on 842ef53 (run 50696366812, job 156443615060, `camera-05-export: PASS`) and on e9b9ce7 (run 50696688287, job 156444786007), with no NEAR-TIMEOUT line in either. So both layers catch a renamed testID in a promoted camera flow: Jest first, the emulator gate second. Emulator only. | b9d84c4, 842ef53 |
| CI on 070d8a6 (iOS, 2026-12-21) | ios-e2e job 156415002923 FAILED two gating flows; every other job on run 50688456495 was green. (1) Hebrew 06-paywall: the Subscription screen opened but showed neither Upgrade nor the free-takes line (both need `support.voiceFollow().ok`), right after the Hebrew run switched the simulator language. Real bug, left over from round 3: deviceSupport re-probes a recognizer "no", but only when a screen renders, and the screens read support once, so Upgrade stayed hidden until the screen was reopened. Fixed with `useRecheckUntil` (src/hooks): while an answer is `no_recognizer` (the only "no" that can change at runtime, see `recognizerSettled`), it re-checks every 3 s for up to 60 s and re-renders once when it settles. It is used on Subscription, Paywall, Onboarding, Prepare, Take, Captions and Export. An independent review found that Onboarding first waited for both captions and Voice Follow to be ok, so a permanent Voice Follow "no" (Android without a recording recognizer, or a flag off) kept a returning captions promise hidden; fixed, and the hook now always uses the caller's latest function. Tests: hook timing, unmount, limit and inline-arrow tests, plus Subscription and Onboarding tests that each fail without their fix. (2) English 09-settings-privacy: the tap on `home-settings` completed in 1.7 s but the screen stayed on Home for the 17.5 s wait (the hierarchy shows Home). That flow passed in every earlier ios-e2e run, so it looks like a lost simulator tap; nothing changed, keep watching. Hebrew 07 passed on its first try again (second run in a row). Simulator only. |
| Android RTL base for Latin-first lines (2026-12-21) | Follow-up from the round-4 review. React Native ignores `writingDirection` on Android, where each line takes its base direction from its first strong letter, so in a mostly Hebrew or Arabic script a line such as "iPhone הוא..." was laid out left-to-right. The prompter now puts a U+200F RLM before such a chunk on Android only (`lineNeedsRlm`, `chunkHasRlm`). It is a separate child, so script offsets, dimming and the Voice Follow highlight are unchanged. The chunk tells the layout handler it rendered the mark, and `stripChunkRlm` removes it from the first reported line. Decided as parity with iOS: every line of an RTL-majority script gets an RTL base, including an all-English line, as `writingDirection: 'rtl'` already does on iOS. Captions keep deciding per cue. An independent review found two more things, both fixed: (1) the in-app caption preview had the same Android gap, so it did not match the burn-in and SRT, which add an RLM; it now uses the shared `textNeedsRlm` and keeps word-highlight indices; (2) the strip decision read refs that could lag one render, so the chunk now reports it directly. Tests: rendering on Android vs iOS, LTR scripts, dimming, scroll geometry with the mark in the reported line (fails without the strip), O(1) re-renders on Android, and the preview (fails without the mark). Not changed: script titles in plain `<Text>` lists (cosmetic). Not checked on an Android device or emulator: the alignment edge for start and center alignment with an LTR and a Hebrew UI. |
| Bug hunt round 5 (2026-12-21) | Read-only review workflow over six areas no earlier round covered (storage and backup, state stores, Voice Follow matching, caption editing, recording, localization and accessibility). Each finder was followed by an adversarial verifier: 12 findings, 11 confirmed, 1 refuted (ASCII-quoted Hebrew acronyms split into two tokens, but alignment still follows them). State stores: nothing found. Each fix was made in its own worktree with a test that fails without it, then reviewed by a separate agent. (1) Backup: one timestamp more than a day ahead (a phone clock set ahead) made the whole app-written backup fail as invalid; future times are now clamped to now on import. Per the review, a script with the same id and the same text is skipped whatever updatedAt says, so a re-import adds no copies. (2) Voice Follow: while lost, each off-script partial result set 'speaking' and the next tick 'lost' again, so the caption and screen readers alternated several times a second; a hold now keeps 'lost'. (3) Captions: nudging a cue edge overwrote the stored word times, which never came back. Word times are now kept and clamped where they are used, and a split falls back to proportional timing unless both halves keep MIN_CUE_MS. (4) 'N captions ready' is announced once per Generate, not after every edit. (5) Recording: Android Voice Follow (separate audio) takes get half the space, so the audio mux can write its second copy instead of saving a take near the limit without sound. A Home press or camera interruption after Stop no longer labels the take interrupted. A take saved by the stop watchdog ends when Stop was tapped (it was 3-15 s too long). The low-storage banner uses the take's own limit and reserve: it never promises minutes for a take start() refuses, never says to free up space for one it allows, and does not appear when free space is unknown. That last case was a regression the review caught before merge. (6) i18n: the editor count said '1 words' in every language (it now uses the plural key); the Arabic low-storage line used the counted singular for 2-4 minutes; the line-height stepper used '.' in German, French, Spanish and Portuguese. Jest only; the recording and storage paths were not run on a device. |
| CI on d21d326: host tools on the Ubuntu 26.04 runner image (2026-12-21) | android-e2e job 156475873980 FAILED its gated self-test. The app's self-test passed every check (`media self-test (android): PASS`, both report-only burn-in cases PASS), but the host check printed `ffmpeg not installed: host check skipped`, and the gate correctly counts that as a failure. Cause: the runner image is Ubuntu 26.04 ("resolute") on some runners now. Its packages.microsoft.com source answered 403, so `apt-get update` exited 100, and host-tools.sh chained the install with `&&`, so nothing was installed (`apt exited 100 after 9s`). The e0dfa66 runners still installed ffmpeg normally (install took 55s), so the rollout is partial. Fix: host-tools.sh now runs the install even when `apt-get update` fails; the install's exit decides. A failed update is printed as a ::warning:: with the apt log, and a tool that is still missing still fails the check that needs it. The two font steps (frame-play, store-screenshots frame) got the same change. Test: hostTools.test.js case with only the update failing, which fails on the old script. No gate was loosened. |
| CI on e0dfa66 (2026-12-21) | promptly-ci run 50707809051: every job green (js, android, ios-build, ios-e2e, android-e2e, -extra, both -wide, android-upgrade, frame-play). Contains the useRecheckUntil fix (d21d326) and the Android RTL mark. iOS: Hebrew 06-paywall PASS (the flow that failed on 070d8a6 with Upgrade hidden), 09-settings-privacy PASS (40 s), 06-paywall-links PASS (gating). Hebrew 07 passed on its first try for the third ios-e2e run in a row (0af33ba, 070d8a6, e0dfa66). Android: camera-05-export PASS, selftest PASS (host tools installed normally on this runner). No NEAR-TIMEOUT line in android-e2e or ios-e2e. One run, simulator and emulator only. |
| CI on 7ec961a: flow 14 on iOS, B62 again (2026-12-21) | promptly-ci run 50730917157 (round 7): every job green except ios-e2e (job 156550279181), where gating 14-deep-links failed on its first link (`promptly://export/does-not-exist`, 'This take no longer exists.' not visible after 21.1 s, NEAR-TIMEOUT 105%). Everything else on iOS passed: 09-settings-privacy (53 s), 14-deep-links-not-found (the same kind of links), Hebrew 01, 06, 07, 10 and 15. Evidence: the link alert appeared at once and its Open was tapped (`linkAlertSeen` set), and `ios-link-log.sh` shows SpringBoard sending and Promptly receiving the only `UIOpenURLAction` at 05:58:19.83. Correction after a 3-agent read-only investigation (two independent traces plus an adversarial review, checked against the Maestro 2.13 source): Maestro prints '[Failed]' only after the onFlowComplete hooks, so counting back the logged step durations puts the Open tap at about 05:57:28-30 and the end of the 20 s wait at or before 05:58:10.7. iOS therefore handed the URL to the app about 50 s after the tap and at least 9 s after the wait had already failed, while the failure probe had the Create sheet open; d79e169 had the same shape (about 34 s late). Killed hypotheses: the native emitter dropping the event, and expo-router dropping or holding the navigation (deterministic code paths; scratch Jest tests with the real expo-router navigate correctly from Home and over Create). Still open but unshown: a URL that reaches an app that is already active and idle being presented late or only on the next touch (on d79e169 the export sheet appeared on the probe's tap); it hinges on unmeasured hook time. Next step done in this commit: `print-e2e-diagnostics.sh` prints each failed-flow row with its absolute UTC start and end (commands.json `metadata.timestamp`), so the next failure lines up exactly with the UIOpenURLAction time. Decision rule: if the app had under about 3.5 s with the URL, B62 is late delivery by iOS (a harness effect) and gets a CI label, not an app fix; if it had 5 s or more with no export sheet, reproduce locally with Linking.openURL on the app's own scheme while idle. The run's artifact (id 17414257843, expires 2026-12-28) holds the exact timestamps, but this sandbox cannot download it (the artifact blob host is not allowed). B62 stays open with this as its fourth recorded failure. |
| Bug hunt round 9 (2026-12-21) | Cross-cutting read-only review with six more lenses (permissions, offline and network, iOS vs Android, accessibility behaviour, security and untrusted input, performance at scale). Adversarial verifier per lens: 10 findings, 9 confirmed (two were the same paywall bug), 1 uncertain but fixed (cost measured, no freeze shown); security: nothing found. Each fixed in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved). (1) Voice Follow's far search ranked by distance as much as by match quality, so on long scripts a section skipped more than about 1,500 words ahead was never found and the prompter held; it now ranks far candidates by matches first, with distance as a tie-breaker. A non-repeating 20,000-word test finds skips at 2,000, 8,000 and 15,000; the benchmark table is identical before and after (English: clean 100.0%, skips 94.9%, riffs 97.0%, 2.5 false jumps per 1,000 words) (b917b30). (2) A refused speech permission made every Voice Follow take fail with the generic 'stopped for this take'; Record now says the permission is off with Open Settings, and Prepare asks before opening the camera (Open Settings, Use Timed scrolling, Cancel) (ea9a877). (3) The captions permission message named only speech recognition; Android now names the microphone and iOS names both (b8cfd97). (4) The mic check stayed on 'Microphone access is off' after the mic was allowed in Settings; it re-checks when the app becomes active (5468976). (5) A purchase or restore that finished after the paywall was closed called router.back() and popped the screen below; access is still applied, navigation is skipped (addfdf4). (6) Screen readers were not told when autosave failed, and the Create sheet's errors were silent on iOS and not repeated (35ab7e9). (7) During a Voice Follow take every render re-tokenized the rest of the script (about 26 ms JIT, 100 ms jitless for 20,000 words); a per-script index answers it by binary search, and the editor memoizes its word count (d0322ff). New copy in 7 languages is machine-written (F15). Jest 2755 tests (189 suites); none of it checked on a phone. |
| CI on d0322ff: iOS core run lost the simulator, flow 13 tap missed (2026-12-21) | promptly-ci run 50743927529 (round 9): every job green except ios-e2e (job 156590586334). (a) Harness: the core run stopped at 01-first-run with `maestro.DeviceUnreachableException: Device became unreachable during setPermissions` (3m37s), after which every core flow failed at once; the later Hebrew and new-flow steps ran normally on the same simulator, so this is the simulator, not the app. (b) Test bug, fixed in 6f42540: gating 13-take-retake-delete failed with 'Assertion is false: id: mode-voice, selected is visible'. The scroll to mode-timed finished in 1.8 s, the tap on mode-voice completed, no paywall opened, and the failure screenshot shows Prepare still scrolled to the top with the setup tip and the format list, the mode row out of sight. Prepare's Open camera footer sits below the ScrollView; on the iOS Simulator XCTest still reports the clipped mode row with a frame inside the screen, so Maestro counted it as visible, did not swipe, and the tap landed under the footer. None of round 9's commits touch mode selection (ea9a877 changes only what Start does in voice mode). Fix: every scroll to a mode button uses centerElement (6 flows), and `scripts/__tests__/prepareModeScroll.test.js` fails without that (11-store's presence-only check is the one listed exception). Not yet shown green on iOS: waits for the CI run on 6f42540. |
| CI on 791cd8b and 022797d (2026-12-21) | promptly-ci runs 50776619352 (791cd8b, round 13) and 50781182169 (022797d, round 14): js, android, ios-build, frame-play and every Android e2e job green, including the Hebrew core flows that stopped on a Maestro driver start timeout on 172fe36 (so that failure was the harness). Both ios-e2e jobs were cancelled while queued by newer pushes, so rounds 13 and 14 have no iOS e2e result of their own yet; the next run that reaches ios-e2e covers them. |
| CI on 4afba29 (green, 2026-12-21) | promptly-ci run 50762591872: every job green, ios-e2e (job 156653404475) included, so it is now the latest fully green run. It carries the centerElement fix (6f42540), the round 10 fixes and the speech-locale alignment; the gating 13-take-retake-delete passed on iOS and on Android. Run 50776619352 on 791cd8b: ios-build green, so the new promptly-media Swift function (availableCapacityForImportantUsage, f990ad1) compiles; it has not run on a phone. Run 50770603795 on 172fe36: android-e2e failed only in the Hebrew core group, where 06-paywall, 10-ai-hidden and 15-settings-persist each stopped before their first step with 'Maestro Android driver did not start up in time' (a harness start failure; all English flows, the new flows, the store screenshots and Hebrew 01-first-run passed in the same job). Not re-run: the same flows run again on the newer commits 791cd8b and 022797d. |
| CI on 5dac321 (green, 2026-12-21) | promptly-ci run 50750172793: every job green, ios-e2e (job 156612679296, 74 min) included, so it is the latest fully green run. Same app code as d0322ff plus the B62 diagnostics change; it ran before the centerElement fix (6f42540), so the gating 13-take-retake-delete passed there with the old scroll. That makes the d0322ff failure intermittent: it depends on where the mode row lands under the footer, which the fix removes as a cause. The fix itself is still waiting for an iOS run (6f42540's ios-e2e was cancelled when newer commits came in). |
| Bug hunt round 24 (2026-12-21) | Read-only review with five more lenses (first launch and onboarding, long takes and resource limits, templates and samples, settings that must apply everywhere, Voice Follow at runtime). Adversarial verifier per lens: 9 findings, 5 confirmed, 1 uncertain, 2 refuted (one lens, templates and samples, found nothing). Refuted findings include Voice Follow's 'Listening'/'Following' status announcements. Uncertain, left as it is: an Android Voice Follow take buffers its whole audio in one cache PCM file and reads it into one array at Stop. That is real in the library, but it only fails on a low-heap device and only if one recognizer session lasts the whole take, which no evidence shows; it needs a device check of a 40-60 minute take. Each fix in its own worktree with a failing-first test and a separate review that reverted only the source (all 5 approved). (1) Fresh install on a phone whose first language has no UI dictionary (for example Italian): the UI and 'Try a sample' are English (or French), but Voice Follow and captions listen in it-IT, so the guided first video got wrong-language captions. The speech language is not changed. Prepare now shows a note naming both languages, with a button to Settings, while they differ (new copy in 7 languages; 71773a0). It only appears on the Prepare visit that 'Try a sample' opens. (2) Caption generation for a long take did not keep the screen awake, so auto-lock (30 s in Low Power Mode) suspended the app and the run failed. Keep-awake now holds, with its own tag, while generation is running (15bdedd). (3) The always-black Record screen had dark status-bar icons in Light appearance. It now sets a light status bar while focused (003b0bb). (4) Settings > Appearance did not reach native UI (keyboard, alerts, Android dialogs). ThemeProvider now calls Appearance.setColorScheme (080981d). (5) Android: changing the phone language between LTR and RTL while the process is alive remounted the app with a stale JS I18nManager.isRTL, so layout was half mirrored, and forceRTL(true) was persisted even when the device language was already RTL. Bootstrap now reloads JS (reloadAppAsync) when the wanted direction differs from the loaded one, and forces RTL only when the device language is not RTL itself, which is the Persian case (6126552). Reviewer notes left as they are: bootstrap keeps running for a moment after requesting the reload (safe: recovery is idempotent and the scratch cleanup touches only old scratch files); a forceRTL(true) persisted by older builds is cleared on the next change to an LTR language. None of (2)-(5) has been checked on a device; Jest 3310 tests (216 suites). |
| Bug hunt round 23 (2026-12-21) | Read-only review with five more lenses (editor input under real keyboards and IME, export/share files, upgrades and data compatibility, analytics and logging privacy, camera controls). Adversarial verifier per lens: 9 findings, 3 confirmed, 1 uncertain, 5 refuted; the upgrade lens found nothing that holds. Refuted: undo steps that hold a half-composed IME reading (the same designed pause-based step as half-typed Latin); a newer-format backup refused as 'not a Promptly backup' (no build writes a newer format); voice_follow_trial_used not withdrawn for a refunded take, and the Mic check's prompt not tracked as permission_result (analytics gaps without user impact). Uncertain, left as it is: an iOS countdown keeps running while the app is only 'inactive' (Control Center, app switcher). That is the documented rule in docs/architecture/recording-reliability.md (only 'background' stops a countdown), like a camera self-timer. Each fix in its own worktree with a failing-first test and a separate review that reverted only the source (all 3 approved). (1) iOS Chinese Pinyin in a caption cue: updateCueText collapsed every Unicode space on each keystroke, including the U+2006 that Pinyin puts between syllables while composing, so the controlled value changed mid-composition and iOS ended it. Multi-syllable words could not be typed. While typing, only ASCII whitespace is collapsed now; on save normalizeCueTexts collapses the rest (keeping no-break and ideographic spaces) and trims, so no U+2006 reaches SRT or burn-in (56bf4f2). (2) A partial mux output in cache/scratch from a take killed while saving was never removed: launch cleanup covered cache/exports only. cleanScratch now runs at launch after orphan recovery. It deletes only scratch files written before this session and older than 10 minutes, skips active takes, and never touches the recordings folder, where Restore sound's WAVs and timing file live (45e21d6). (3) iOS Quality setting: vision-camera 5.2.3 ranks the preview's own resolution bias above the video output's, so 720p recorded the 1080p format on most iPhones and 1080p recorded 4K on a 12.9/13-inch iPad Pro. The record screen now puts the video output's resolution bias first, then fps; the fps penalty still dominates the format choice when a 60 fps format exists (53965d2). The file's real resolution has not been checked on an iPhone or iPad. Jest 3279 tests (214 suites); none of it checked on a phone. |
| Bug hunt round 22 (2026-12-21) | Read-only review with five more lenses (free tier and Pro gating, the timed teleprompter engine, timers and listeners that outlive a screen, dates and numbers across the 7 languages, routing and the navigation stack). Adversarial verifier per lens: 10 findings, 8 confirmed, 2 refuted. Refuted: the server treating a subscriber in a billing grace period as Free (RevenueCat's own SDK decides 'active' from expires_date the same way), and take/version times ignoring the region's 24-hour setting. Each fix in its own worktree with a failing-first test and a separate review that reverted only the source. (1) A free Voice Follow take was counted even when the recognizer failed right after it started (language not supported, no on-device model, service not allowed), so a user whose language cannot be served could use up every free take without Voice Follow ever working. The first fix counted at the first heard speech and reworded the FAQ, which decides F6 (still a founder choice), so it was not taken. The take is still counted at start, and it is given back (at most once, never below 0, never for Pro) when the recognizer stops on a terminal error before hearing any words. Silence, our own stop, 'interrupted' and errors after speech keep the count. No copy changed (3b8fbab). (2) Timed scroll drifted from the set WPM. The frame callback was re-registered on every render (Record re-renders about 4 times a second during a take), and each first frame counted a fixed 16 ms. Steps now come from frame timestamps kept in a shared value: the first frame after play or resume adds nothing, and the 64 ms cap is kept. The callback identity is also stable (5c2211c). (3) iOS VoiceOver: Home, still mounted under the Take screen, announced 'Your first take is ready' and cut off the Take screen's warning. It is now announced only while Home is focused (8ca1271). The review found that this repeated the announcement on every return to Home; my follow-up 4d7ebc9 announces it once. (4) Captions editor: the take kept playing, with sound, under Settings after 'Speech language'. The editor now pauses on any focus loss. That button opened Settings twice on a double tap, and cue times showed '0:03.4' next to '0,1 s' in de/fr/es/pt; both are fixed, and SRT stays as it is (e076de1). (5) Search folding and folder-name keys lowercased with the device locale, so on a Turkish or Azerbaijani phone 'insta' missed 'Instagram' and 'ideas' could sit next to 'Ideas'. Both now use a locale-independent lowercase, and search also folds dotless 'ı' (df7d501). (6) Diagnostics speech-language lines: Arabic showed two colons, and he/fr/es/pt used the plural with 1. The list is now part of the translated sentence, with singular forms (d579cc0). (7) A double tap on a Settings row opened the page twice (1f426b0). Reviewer notes left as they are: the hidden diagnostics entry shares the Settings single-flight guard, so a fifth version tap within 800 ms of a row push opens nothing. Jest 3268 tests (214 suites); none of it checked on a phone, at 120 Hz or with a screen reader. |
| CI on c6b5877 (green, 2026-12-21) | promptly-ci run 50803910872: every job green, so it is now the latest fully green run. That covers js, android, ios-build, android-e2e, both android-e2e-wide variants (api35 phone, tablet), android-e2e-extra, android-upgrade, frame-play and ios-e2e (job 156804786411). It is the first ios-e2e with the B109 Home settle wait (4f3e21f). All gating core flows passed, 12-help included: 12-help had lost a tap on Home in run 50770603795. The new-flows group, the Hebrew flows, the self-tests and iPad flow 20 (portrait and landscape) passed too, and the dark and large-text tours captured 7/7. This run does not include the flow 02 undo fix (8b7be9c); its 02-editor-undo-redo passed here, because the iOS eraseText happened to be quick enough this time, which matches the cause found on afe715c. Runs on a87a55f (50809267517), 4f3e21f, 6abe182 and bf5ad35 were cancelled by newer pushes before ios-e2e ran. 7f6fd7e, d9110ca and 29294c5 are still running, and promptly-ios-stress 50800024820 (4f3e21f) is still in progress. |
| Bug hunt round 21 (2026-12-21) | Read-only review with five more lenses (screen-reader flows, script versions, emoji and combining marks, caption preview against burn-in, error messages and dead ends). Adversarial verifier per lens: 13 findings, 11 confirmed, 2 uncertain. Each fix in its own worktree with a failing-first test and a separate review that reverted only the source (all 7 approved). (1) VoiceOver: the take screen's 'Saved without sound' and interrupted / storage-full / partial-audio notices were never announced, and on a first take the tip was announced instead. They are now announced, and the tip stays quiet while a warning shows. A second identical Paywall Restore result and a second caption copy on Export are announced again, and the support-address fallback is announced when it appears (653d744; the fallback item was the uncertain one, kept because the announcement is harmless). (2) Captions editor: 'language not supported' offered a Retry that could only fail. The message now names Settings > Speech language in 7 languages, and a button opens Settings instead of Retry. Shift-all and per-cue nudges are announced on iOS (30302da). (3) Restoring a version whose text equals the current text wrote a duplicate 'Before a restore' row and moved the script to the top of 'Last edited'. That is now a no-op, and addVersion skips a row identical to the newest one (a060dce). (4) Library search stripped every combining mark, so Hindi, Bengali, Thai and Japanese searches matched scripts without the word ('パン' found 'ハンバーガー'). Only real diacritics (Latin, Greek, Cyrillic, Hebrew, Arabic) are now folded, and kana voicing is recomposed (ee1428a). My follow-up 29294c5 also drops emoji variation selectors, so '❤️' still finds '❤'. (5) Caption wrapping could cut a skin-tone emoji, ZWJ sequence or flag apart, and a 57-character Chinese or Japanese cue (or a short word before a long one) split off a one-glyph cue lasting about 50 ms. Breaks now land on grapheme boundaries, and capped parts are balanced. Latin cues that need capping now split into even parts (for example 39 + 45 instead of 52 + 32) (f5029ad). (6) Caption preview, for builds with burn-in only (off in store builds): the text wrapped about 7% narrower than the native renderers, a 10 pt floor made the small editor preview larger than the export, and the box was anchored by its top edge 20 pt above positionY, while native centres it there. All three now match the native layout (9b306f0). (7) iOS denied paste ('Don't Allow', or Paste from Other Apps = Deny) said 'Your clipboard is empty.' It now says the app could not read the clipboard and offers Settings, on Create and in the editor (58ce3e3; new `services/clipboard.ts`). Not fixed: the two-line cap counts 28 characters for every caption style, so Bold and Pop cues burn in as 3 lines (uncertain; a documented width approximation, and burn-in is off in store builds). The CJK display-width line budget is also left as is for the same reason. Reviewer notes left as they are: the take tip stays quiet for the rest of that visit once a warning has shown; installing a missing on-device model without changing the language needs the captions screen reopened; Hangul jamo and Indic conjunct clusters are not covered by the grapheme guard when a single word is longer than a line. Jest 3213 tests (213 suites); none of it checked on a phone or with a screen reader. |
| Bug hunt round 20 (2026-12-21) | Read-only review with five more lenses (the same data changed from two screens, orientation and window size, correctness at scale, operations interrupted by background or kill, the AI server). Adversarial verifier per lens: 5 findings, 3 confirmed, 2 refuted; the cross-screen and server lenses found nothing. Refuted: landscape takes drawing the caption preview on the letterbox (already B89, deferred as a scope change) and a Voice Follow take killed during its audio merge coming back as a recovered video-only take (the documented orphan-recovery path). Each fix in its own worktree with a failing-first test and a separate review that reverted only the source (all 3 approved). (1) Record, portrait: the side slots had fixed widths (120 + 82 + 120) that do not fit a 360 or 375 pt phone, and the Timed speed group spilled past its slot (about 3 pt at default text, 11 pt at 1.8x), so the right part of '+' (faster) lay under the record button: a tap meant to speed up stopped the take. A pure helper (`features/recording/controlsLayout.ts`) now sizes the row padding, an 8 pt gap that keeps the 8 pt hit slop off the record button, the slots, and stacks the speed value above -/+ when it does not fit; the value's text scale is capped at 1.3 (816a49d). At 320-390 pt the value now stacks even at default text; nobody has checked the fit on a phone. (2) In Android split-screen or iPad split view, the rotate hint and the safe-zone guide followed the window's shape, not the device orientation that decides the file; a new `useScreenOrientation` hook (screen dimensions, no new dependency) drives them, and the window shape still picks the control layout (7d32a93). (3) 'Use script' caption correction for long takes started at script word 0 and searched at most 5,000 words ahead, so a take read from deep in a long script (part 3 of a 20k-word script) got no corrections and could pick up low-confidence wrong ones. A 3-word index of the script now locates where the take, and any chunk that loses its place, starts (linear in script length); a chunk's matches apply only when it passes the confidence check (7f6fd7e). Reviewer notes left as they are: correction is all or nothing per 1,000-word chunk, so a restart halfway through a chunk leaves that part uncorrected (the next chunk is found); windows narrower than 320 pt are not covered by the layout helper. Jest 3167 tests (211 suites); none of it checked on a phone. |
| CI on afe715c, 6abe182, 4f3e21f and c6b5877 (2026-12-21) | promptly-ci run 50791811864 (afe715c): every Android job and frame-play green; ios-e2e (job 156749284895) passed every core flow, 12-help included, and failed the gating new flow 02-editor-undo-redo: after `eraseText: 6` (4.1 s on the Simulator) Undo showed 'Alpha beta gam', not 'Alpha beta gamma.'. The editor snapshots 1.2 s after the last keystroke, and the slow erase paused longer than that, so the half-erased text was a correct snapshot; flow 02 now appends a word with inputText and asserts the body text exactly after Undo and Redo (8b7be9c, scanning test `undoFlowSteps.test.js`). Run 50798848370 (6abe182): android-e2e-extra gate b54-killed failed because the clear-state launch sat on the splash for the whole 90 s wait (screenshot decoded from the log), right after the B53 backup step restarted the app twice (`bkup TRNB`); no crash line. That is NEW-splash again (first seen in Hebrew 01 on 9de22aa, 1 in 7 runs then). android-e2e-extra printed only crash lines, so each failed flow now keeps and prints its window's app-start, JS and ANR logcat lines (d9110ca); no retry added, cause still unknown. Runs on bf5ad35, 6abe182 and 4f3e21f: every Android job green except that b54 failure; their ios-e2e were cancelled by newer pushes. Run 50803910872 (c6b5877, with the B109 Home settle wait): every Android job and frame-play green, ios-e2e still running when this was written. |
| Bug hunt round 19 (2026-12-21) | Read-only review with five more lenses (untrusted names and paths, Voice Follow tracking, caption generation and timing, touch gestures and double taps, persisted state across updates). Adversarial verifier per lens: 9 findings, 5 confirmed, 4 refuted; the update/persistence lens found nothing. Refuted: four double taps (Record start/stop, Record and paywall Close, take Delete). Record's start-then-stop toggle is designed and tested; for the others the screen or the system alert is gone or modal before a human's second tap lands. Each fix in its own worktree with a failing-first test and a separate review that reverted only the source (all 3 approved). (1) Voice Follow, in one commit (a880462): (a) an ad-libbed phrase that also closes the script ('don't forget to like and subscribe') made a confirmed far jump to the last line and set 'finished', and reading the body never brought it back (back moves search only 40 words, the far search only forward). The aligner now remembers the spot before a far jump and, until the new spot is confirmed by 4 words of progress or 16 spoken words, also checks the words against that spot and moves back on two updates in a row; the status leaves 'finished' again. (b) A repeated line ('I am enough. I am enough.') stuck on the copy just read when a segment's first result had 2+ words after a pause; when every word heard is new speech, a copy ending at or behind the cursor now loses a tie. (c) After a pause, one coincidental word could move the prompter up to 6 words ahead; a step beyond the words just spoken now needs two new matches, but a single word may still step over two words the recognizer missed (delta 3), which the benchmark needed. Benchmark: every metric in 7 languages equal or better (e.g. ar riffs 95.1 to 96.3 %, en combined 90.8 to 91.3 %); no threshold changed. (2) Android captions: the recognizer gives the last word of each result zero duration, so each sentence's cue vanished as its last word was said and the take's final word was cut. Zero-length words get an estimated end (the existing per-character estimate, cut at the next word and the end of the part), and a cue stays at least 300 ms after its last word starts, never past the take's end (84c3889). My follow-up: that padding no longer stretches a cue past maxDurationMs (a87a55f). (3) A hand-edited backup with ids like 'a/b', 'q?1' or 'a%20b' imported 'successfully', but the scripts could never be opened (routes are built from the raw id). Route-unsafe ids now get fresh ones on import, with folders and versions remapped; app-written UUID ids are kept (d64eab9). Reviewer notes left as they are: far jumps still need no stronger evidence (recovery relies on the remembered spot); a soft-deleted script restored under an unsafe id from an earlier import keeps it. Jest 3066 tests (209 suites); Voice Follow and captions not checked on a phone. |
| Bug hunt round 18 (2026-12-21) | Read-only review with five more lenses (error handling and recovery, input at the import boundaries, number and duration math, effect cleanup after unmount, and the leftovers named in earlier rounds). Adversarial verifier per lens: 7 findings, 3 confirmed, 4 refuted; the number-math lens found nothing. Refuted: a take screen that says 'no longer exists' when only the script read fails (no trigger from a user action; the failed-load wording is deliberate, B14); closing Export while the video is still being copied to Photos (the copy finishes and is flagged; only the toast is missed); and two leftovers already logged by rounds 15 and 17, which this round fixed anyway. Each fix in its own worktree with a failing-first test and a separate review that reverted only the source (all 5 approved). (1) Script editor: with storage writes failing (a full phone, SQLITE_FULL) the screen said 'Not saved, retrying…', but Back ran one last save and, when it failed or was still running, armed no retry, so the edit was dropped silently. Leaving is now held while a save has failed: Cancel / Discard / Try again, as the captions editor does; Try again waits for a running save and leaves only once the text is stored (ba2c5b3; 2 new strings in 7 languages). Review follow-up: Discard pressed while a save was still running could be stored after all when that save failed; Discard now replaces the pending edit with a clean copy (c6b5877). Still open, by design: if the first failure happens only in the save on leaving, there is no screen left to warn on. (2) Create › From file accepted caption files (Android's 'text/*' matches text/vtt): a .vtt, .srt or .sbv became a script with 'WEBVTT', cue numbers and timecodes, and kept '.vtt' in the title; only the cue text is imported now, inline tags and NOTE/STYLE blocks dropped (6cf3bc4). Review follow-up: SRT cues written without blank lines between them leaked the next cue's number and timecode (ce8cf73). (3) Markdown import kept setext '===' underlines, code fences and Obsidian [[wikilinks]], and the wikilink counted as a template blank in the editor stats; underlines and fenced blocks are dropped, wikilinks keep their visible text, embeds are dropped, and '[[x]]' no longer counts as a blank (f60016e). (4) Captions saved with all-blank cues before 1d978d4 showed as captioned on Home and Takes and opened the editor as empty fields; the summary query now needs a cue with text, and the editor offers Generate (764d1d4). (5) Restore sound and 'Saved without sound' showed on a take the screen calls unplayable (Restore can only fail there); both are hidden then (ca24839). Reviewer notes left as they are: a closed '~~~' or ``` pair in a Markdown file drops the text between them (CommonMark code block, documented), a WEBVTT file with no timing line imports as plain text, and [[Page#Heading]] keeps the '#'. Jest 3051 tests (209 suites); none of it checked on a phone. |
| B109 on iOS: 12-help on 172fe36 (2026-12-21) | promptly-ci run 50770603795, ios-e2e job 156679728118: every flow passed except gating 12-help. `tapOn home-settings` COMPLETED 1 ms after `home-create` was seen, Settings never opened, and the scroll to `settings-help` failed after 21.4 s on plain Home (hierarchy: Home with the checklist and a recent script; the screenshot is black). This is the 'immediate' shape of every lost iOS tap in docs/testing/ios-tap-unchanged-b109.md (the probe lost taps only in immediate mode). Applied that note's fix 3, which retaps nothing: `skip-onboarding.yaml` now waits (optional, 5 s) for content that only shows once Home's library load is in (`home-try-sample`, `home-script-item`, `home-take-item` or `home-load-retry`), so a flow's first tap no longer follows Home's first frame (4f3e21f). `scripts/__tests__/homeSettle.test.js` keeps the wait optional, short, tap-free and its ids real. The cause of a lost tap is still not proven (app layer not excluded); a later lost tap after this wait would point away from load timing. |
| Bug hunt round 17 (2026-12-21) | Read-only review with five more lenses (camera settings, take playback, localization consistency, performance and leaks, help/legal/support). Adversarial verifier per lens: 10 findings, 5 confirmed, 2 uncertain, 3 refuted (a missing camera side stuck on 'No camera': Flip on the same screen recovers; caption preview sizing against the box: the box is a true 9:16; a disk-capacity read per render: not measured to cost anything). Fixed in 6 commits (the 5 confirmed plus the uncertain editor lag, which had a low-risk fix), each in its own worktree with a failing-first test and a separate review that reverted only the source (all approved), plus one test change of mine. (1) Flip on Record was not saved, so Retake and reopening Record went back to the saved side; Flip now writes the camera setting (6b889c0). (2) A take whose file cannot be played (an unfinished recovered MP4 or a corrupt file) opened as a black player with 'Duration 0:00', the recovered note and Captions/Export enabled; the Take screen now shows 'This video can't be played' from the player's error status or a recovered take with no metadata, hides Captions and Export, keeps Delete and Retake, and never deletes the file (a090f05). Restore sound can still show on such a take with missing audio. (3) Script titles, folder names and search text were put into Hebrew/Arabic sentences without bidi isolation (Move to folder, Delete folder, empty search); they are now isolated as takes.forScript already was (37d8ff1). (4) Every one-button alert showed an English 'OK' on Android in all 7 languages; a notify() helper passes a translated common.ok, and a scanning test fails on any Alert.alert without buttons (2104218). (5) The editor counted the words of the whole script twice and split the whole body for the title on every keystroke; the stats now come from a deferred copy of the body, seconds reuse the word count, and the title stops at the first non-blank line (0b59bef). My follow-up replaced its 0.5 ms timing test with a call-count check, so a loaded CI runner cannot make it fail (6abe182). (6) AI Studio's Report said the draft was reported even when no mail app opened; it now waits for the mail app and otherwise shows the support address with Copy, shared with Help (9b4ec47). AI is off in production (F10), so this path is not reachable today. Left as it is: the captions editor re-renders every cue row 10 times a second while the video plays (uncertain, not measured). Jest 3021 tests (207 suites), server Vitest 166; none of it checked on a phone. |
| Bug hunt round 16 (2026-12-21) | Read-only review with five more lenses (audio interruptions and routes, templates and rehearse, deep links, database upgrades, Home and folders). Adversarial verifier per lens: 7 findings, all confirmed; the deep-link and database-upgrade lenses found nothing. Fixed in 7 commits, each in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it, plus two follow-ups of mine. One fix was rejected in review (its pause rule merged words such as '*key*//Now' and moved an opening quote onto the previous word) and redone. (1) iOS 'separate' Voice Follow audio (the D4 fallback, not the default): a headset connected or removed mid-take changed the input rate while the library kept writing into the same WAV, so the rest of the sound played at the wrong speed; the iOS persist options now fix the file at 16 kHz 16-bit, so the library converts every route into one format (8c02eb1). The library's converter sizes its output from the buffer capacity, so a short gap or repeat is still possible on a route change; this needs the VF-01b device check. (2) iOS: a take ended by a phone call, Siri or app switch finishes its file but is reported as a recorder error (AVError.sessionWasInterrupted), so it was saved as 'recovered' and labelled 'the end of the video may be missing'; a recorder error within 3 s of an interruption with a non-empty file is now saved as a normal take with the interrupted notice (f96b27f), and my follow-up limits that to iOS, since on Android an error after backgrounding can leave an unfinished file (e977fe0). (3) The Bluetooth headphones hint on Record never refreshed, so it kept saying headphones were connected after the user disconnected them; it is re-read on return to the app and every 2 s while Voice Follow is ready (93e2ceb). (4) Footnotes '[1]', checkboxes and Markdown links were counted as template blanks to fill in; a blank now needs a letter and is not a link (d6aa261). '[citation needed]' and reference-style link definitions still count. (5) *Emphasis* never parsed in Chinese, Japanese or Thai text, so the asterisks showed raw; a letter of an unspaced script may now touch the mark (a37f209), and my follow-up applies the same rule to Markdown bold on import (afe715c). (6) The Home checklist ticked 'Write a script' for a blank script left without typing; reconcile now counts only scripts with content, using the editor's untouched rule (25bebed). Home checks the 3 most recent scripts only, so a rare case (three newest blank, an older one with text) ticks it on a later load. (7) With 'Use script', caption correction lost the script's punctuation next to reading marks ('*word*.', '¿*Listo*?') and merged sentences; matching now runs on a same-length copy of the script with marks blanked and pauses as word boundaries (bf5ad35). 'Say **hi**.' (a double asterisk, not a mark) still loses the period. Jest 2998 tests (203 suites), server Vitest 166; none of it checked on a phone. |
| Bug hunt round 15 (2026-12-21) | Read-only review with five more lenses (purchases, export and native media, AI client, accessibility and layout, privacy and analytics). Adversarial verifier per lens: 8 findings, 7 confirmed, 1 refuted (a storage-specific message when export or Restore sound fails on a full disk: the generic 'Try again' text is true, so it is an enhancement, not a bug); the AI-client lens found nothing. Fixed in 6 commits, each in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved), plus one follow-up of mine. (1) The paywall told a subscriber who had already turned off auto-renew to cancel to avoid being charged again; the notice now shows only while the subscription renews (still shown when the renewal state is unknown) (1deb9e2). (2) Clearing every caption's text and saving stored blank cues, so Export shared an empty .srt, said the caption text was copied with nothing copied, and turned burn-in on with nothing to draw; blank cues are dropped on save and Export and Take use a shared hasCaptionText check (1d978d4). The Takes list still uses its own SQL check, so blank cues stored before this fix show as captioned there until they are saved again. (3) Captions editor: nothing handled the keyboard, so it covered the cue being edited, and the Undo/Save footer sat under the home indicator or Android navigation bar; the screen now uses a SafeAreaView and a KeyboardAvoidingView like Screen (c66e929). (4) Take screen: the note field below the video was always under the keyboard on iOS; the screen now passes keyboard to Screen (fdef031). (5) Android 15+ windows are edge-to-edge (RN 0.88 sets the flag; Modals follow it), so adjustResize no longer shrinks the window and the folder-name sheet and the bottom of keyboard screens went under the soft keyboard; sheets, keyboard screens and the captions editor now pad for the keyboard on iOS and Android 15+ (826740e), and my follow-up keeps Android 14 and below on the OS resize so the content is not lifted twice (5092149). Whether keyboardDidShow fires while a Modal sheet has the keyboard on Android is not proven; this needs a device. (6) 'Delete all my data' left deleted script text, captions and notes readable in freed database pages and old WAL frames; the database now opens with secure_delete and delete-all runs a checkpoint, VACUUM and a second checkpoint, best effort and logged without content if it fails (f72eb47). Connections opened for exclusive transactions (backup import) do not get secure_delete. Jest 2960 tests (201 suites), server Vitest 166; none of it checked on a phone. |
| Bug hunt round 14 (2026-12-21) | Read-only review with five more lenses (Library and sharing, teleprompter rendering, onboarding and settings, script editor, server limits). Adversarial verifier per lens: 9 findings, 8 confirmed, 1 uncertain and not fixed (the speech language is saved at install and does not follow a later change of the phone or app language; whether it should is a product choice, so it is left as a question). Fixed in 8 commits, each in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved). (1) Deleting a second script while the Undo bar was still up was not announced by VoiceOver or TalkBack; each delete now announces and the live region remounts (e2b855e). (2) Timed mode: a taller reflow while playing (rotating to portrait mid-take, A+ in a playing preview) made the prompter jump back and fire a false end, and the record screen learned a too-short pace sample; the scroll bounds now update together with the remapped offset (646eaa1). (3) The learned speaking pace counted one word per Chinese/Japanese character or Thai-family letter, about 1.6x too fast against every duration estimate, so 'Use your pace' ran ahead of the speaker; pace is now measured in the same word units as countWords. Spaced languages are unchanged except that a merged two-word number now counts as two words, as countWords already did; old inflated samples are not migrated and fade out through the weighted median (68e297c). (4) Settings > Speech language dropped the device's regional locale (es-MX, fr-CA, ru-RU...) for good once another entry was picked; it now stays in the list (bbd51c3). (5) Version history kept only the newest 30 rows, so about 15 AI Studio applies deleted the user's original text; the oldest row is now always kept with the newest 29 (2f1cd4e). (6) A new blank script never got keyboard focus because autoFocus was read before the script loaded; the body is focused once after the first load (6a5781e). (7) Server: a free entitlement was cached for 10 minutes, so a new subscriber was charged against and shown the free allowance (and, under enforce, refused instead of limited); free entitlements are now cached for 60 s, paid ones still 10 min (4ac4e9c). (8) Server: a counter-store error while handling a provider failure skipped the user's refund and returned a bare 500; the refund now runs first and each step is caught, so the mapped error is always returned (022797d). Reviewer notes left as they are: settle() still stops at the first failing key (over-counts the budget, never under-counts); the error path does not refund the unverified-paid daily unit (unchanged). Server changes are not deployed; AI_ENABLED stays false. Jest 2932 tests (196 suites), server Vitest 166; none of it checked on a phone. |
| Bug hunt round 13 (2026-12-21) | Read-only review with five more lenses (record screen state and interruptions, caption timing and formats, Voice Follow text across languages, files and storage, RTL and large-text layout). Adversarial verifier per lens: 13 findings, 11 confirmed, 1 uncertain (fixed, cheap), 1 refuted (a partial mux file left in cache after a kill: launch cleanup already covers the cache). Fixed in 8 grouped commits, each in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved). (1) A camera error while a take was starting, or one that left no file, sent the screen to 'Recording stopped unexpectedly', and Retry then waited in 'preparing' forever on a stopped camera; it now ends on 'No camera is available' with the Try again that remounts the camera (f38f805). (2) iOS 18: expo-speech-recognition prefixes a space to every transcript after the first final, so the duplicate-final check missed the repeat and the first sentence was captioned twice (89c5ae6; from the library source). (3) Script-aware caption correction dropped French spaced punctuation ('prêts ?', '« Bonjour »', NBSP and NNBSP), and cue text put a space between every Chinese, Japanese or Thai word (3c5a0e6). (4) The iOS caption preview used first-strong direction while burn-in and SRT use the majority rule, so a Hebrew-first, mostly Latin cue was laid out the other way in the preview (ad202de). (5) Voice Follow could not advance past the first phrase of a script written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Burmese): those runs are now one token per character; contractions typed with ´ ` ‘ ʼ now join the word, and Arabic-Indic and Persian digits match 0-9. The benchmark for the 7 spaced languages is identical before and after; CJK and Thai are covered by unit tests only, not measured (5484b0b, 3951a35). (6) iOS free space read systemFreeSize, which leaves out purgeable space, so the low-storage guard could refuse or stop a take on a phone with room; a new promptly-media function returns volumeAvailableCapacityForImportantUsage, with the old value as fallback (f990ad1; the Swift is compiled only by CI's ios-build, not run on a phone). (7) In a Hebrew or Arabic UI, script titles on Home and Takes used a TextInput-only alignment and sat on the wrong edge (25c959a). (8) Hebrew and Arabic strings starting with a Latin name ('Promptly', 'AI Studio', 'SRT') were laid out left to right, the camera permission text included; they start with an RLM, checked by a dictionary test (e50f135), and the Hebrew iOS permission prompts in locales/he.json got the same mark (791cd8b; not seen in a system dialog). Reviewer notes left as they are: editing a French cue can turn NBSP into a normal space; a brief camera stop after returning to the app can flash 'No camera' on Retry before it recovers. Jest 2908 tests (194 suites); none of it checked on a phone. |
| Bug hunt round 12 (2026-12-21) | Read-only review with five more lenses (monetization logic, analytics and privacy payloads, the AI server and Studio client, the 7 dictionaries, take screens). Adversarial verifier per lens: 15 findings; 8 confirmed, 4 uncertain, 3 refuted (three analytics events sent more often than funnel-events.md describes; each was an earlier scoped choice). Fixed, each in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved): (1) Lifetime was decided from the purchase history, so a user whose Lifetime was refunded and who then subscribed was shown as a Lifetime owner and told to cancel their only subscription; it is now decided from the active entitlement (product promptly_lifetime, or no expiry), which matches the server; five test fixtures now use what RevenueCat reports for a Lifetime owner instead of the refund case (b93a2d6; uncertain premise: not checked against a real RevenueCat refund, F3). (2) A quota error within 60 s of a purchase or restore said the allowance was used up (the server keeps a free answer for 30 s); Studio now says Pro is activating and does not reopen the paywall (ba99694). (3) The server's daily spend cap returned the same 503 as a storage failure, so the app said 'something went wrong, try again' all day; it now returns busy_today with 'at capacity today' copy, and checks the budget before the per-device cap is used (3ffa816; server Vitest 162). (4) Arabic subscription and restore messages used second-person forms against ar.ts's own rule; rewritten impersonally, with a test that scans ar.ts (a7e0254). (5) The Arabic word count read '3 كلمة' for 2-10 words (05051aa). (6) A take whose captions were all deleted and saved still said 'Edit captions' (2252d0a). (7) Going Back during Restore sound and reopening the take showed a false failure or offered Restore again; the running merge is now shared with the reopened screen, and a row already restored counts as success (5b2414f). (8) Home's Takes, See all, Settings and recovered-takes card opened twice on a double tap (172fe36). Left for the founder: F23 (the first month's AI allowance includes free use, against the paywall's '150 every month') and F24 (Shorten's default length; the server's worst-case time above the app's timeout). Jest 2847 tests (192 suites), server Vitest 162; none of it checked on a phone. |
| Bug hunt round 11 (2026-12-21) | Read-only review with five more lenses (teleprompter logic, settings and presets, script editing and library, export and share, onboarding and free-tier counters). Adversarial verifier per lens: 10 findings, 8 confirmed (two were the same Record speed bug), 2 refuted as earlier deliberate choices (a mid-take tap-resync counting the pause before speech in the learned pace, scoped in 426257f; sharing only the SRT counting as the first export, which export.test.tsx pins). Each fixed in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved). (1) A blank script that went to Record, Studio or Takes, or gained a take, was still treated as 'untouched' (decided once at first load), so clearing its text and going Back soft-deleted it; now going forward from the editor, or a take or version found on refocus, keeps it (fa3b042). (2) iOS: the SRT share declared the plain-text UTI, and expo-sharing 58.0.19 re-links a file whose extension differs from the UTI's, so captions arrived as '<name>.srt.txt'; the share now passes only the SubRip MIME type (0036385; from the Swift source, not checked on an iPhone). (3) A Timed speed changed on Record before any take was dropped on Close or Back; it is saved at once outside a take, still only at the end during one (2ab3b2a). (4) Library search did not fold curly and straight apostrophes and quotes (iOS Smart Punctuation types ’), nor Hebrew geresh and gershayim (e4a49fb). (5) Markdown front matter (Obsidian, Jekyll, Hugo) was imported as spoken text; a leading block fenced by '---' and a closing '---' or '...' is dropped (0acbe2d). (6) A successful SRT share left an earlier Photos or export error on screen (540c4c9). (7) After Delete all, the setup tip offered 10 free Voice Follow takes while fewer remained; it names the remaining count (5888214), and the Arabic uses the 'المتبقية: {n}' form so 2 is grammatical (896c21b). Reviewer notes left as they are: a .md file that starts with a '---' rule and has another '---' rule later loses the text between them (accepted fence rule); a very fast Back before the refocus check resolves can still soft-delete a blank that did not go forward (restorable, takes untouched). Jest 2822 tests (192 suites); none of it checked on a phone. |
| Bug hunt round 10 (2026-12-21) | Read-only review with five more lenses (storage and backup, time and locale, state and async races, navigation and lifecycle, the recording/export/captions pipeline). Adversarial verifier per lens: 9 findings, 8 confirmed (two were the same double-tap bug), 1 refuted (the 'resets tomorrow' copy for the UTC-day AI cap was a deliberate round 7 choice). Each fixed in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved). (1) iOS appends the device region to a language without regional speech variants ('he-US' on a Hebrew iPhone set to the US, 'en-IL'), that tag became the speech locale, and SFSpeechRecognizer accepts only exact entries of its list, so every Voice Follow take and captions run failed behind the generic 'Voice Follow stopped' message. A pure supportedSpeechLocale() maps it to the language's default region or another supported locale of the same language (never another language; Android unchanged, since its list covers on-device models only); applied after first paint at start-up (bbbd677) and after Delete all (4afba29, a reviewer note), and a 'language-not-supported' error now has its own message pointing to Settings > Speech language. Inferred from the code and Apple's documented behaviour, not seen on a phone. (2) Android Voice Follow: when the last WAV segment's audioend came more than 2.5 s after Stop, the take was muxed without it and the recognizer's timing file deleted, so the sound stopped early with no notice and no Restore; now such a take keeps every WAV and the timing file and is saved as 'Saved without sound' with Restore sound, and the mux-failure branch merges into the timing file instead of overwriting it (f5e67b7). (3) Double taps opened two paywalls (Record gate, Prepare voice mode, Subscription and the other paywall entry points) (889a824) and two editor or Setup screens from Home and the Library (b717666). (4) Captions on a take without sound failed with 'Please try again' forever; now 'This take has no sound to caption', with Restore sound when possible (fe27423). (5) A take recovered after a crash was dated by the next launch; it now keeps its file's time (ff74760). (6) A backup import that added only saved versions said 'Everything in this file is already in Promptly' (14043f7). Reviewer notes left as they are: the language-not-supported notice can still offer Voice Follow retry; the failure branch's timing-file rewrite is delete-then-write (pre-existing). New copy in 7 languages is machine-written (F15). Jest 2804 tests (192 suites); none of it checked on a phone. |
| CI on c11a9d1 (2026-12-21) | promptly-ci run 50723579384: every job green. Contains bug hunt round 6. android-e2e job 156529173701: host tools ready (20 s), camera-05-export PASS, selftest PASS. ios-e2e job 156526426343: 09-settings-privacy PASS (46 s), Hebrew 01, 06, 07, 10 and 15 PASS (07 on its first try, fifth run in a row), no NEAR-TIMEOUT or SLOW-TAP lines. |
| Bug hunt round 8 (2026-12-21) | Cross-cutting read-only review: one lens across the whole app instead of one area (races and ordering, swallowed errors, time, numbers, text, persistence and upgrades); finders read every earlier round first. Adversarial verifier per lens: 8 findings, all confirmed; numbers and persistence: nothing found. Each fixed in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it. (1) Captions finished while the app was already in the background were never saved (only a background event after 'ready' saved them), so an Android process kill lost them (8a05165). (2) 'Delete all my data' used router.replace('/') and left Settings and the old Home under a new Home; now dismissTo('/'), checked on Expo Router's real stack (3cf0c8d). (3) A 403 integrity_required after a request sent without integrity headers (headersFor gave up on a slow link) reset the App Attest key, so slow links re-attested forever; the key is reset only when headers were sent (475cdd7). (4) Server: a Durable Object failure after the quota unit was consumed and before the model call escaped as a bare 500 with no refund; it now refunds and answers 503 temporarily_unavailable. A bookkeeping failure after a successful completion no longer discards the delivered text (808d8af). (5) Server: App Attest keys expired 400 days after attestation even while in use, so paying users silently became 'unverified'; a verified assertion within 30 days of expiry renews the key records (about one write per year per active key) (b29a563). (6) Captions: script-aware correction dropped leading punctuation (Spanish ¿ ¡) and Arabic ؟ ، ؛, and Arabic cues never broke at a question or comma (46979fd); the reviewer caught that commas followed by a closing quote then stopped breaking clauses, fixed with a test (4991673). (7) 'Use this opening' did not end an Arabic opening at ؟, and Voice Follow and library search did not match words written with tatweel or soft hyphens and zero-width characters (a7a5793). Follow-up for the founder (F22): the privacy and store drafts still say App Attest keys are 'kept for 400 days'; with the renewal the accurate text is 'up to 400 days after last use'. Jest 2718 tests (188 suites), server Vitest 160; none of it checked on a phone. |
| Bug hunt round 7 (2026-12-21) | Second-pass read-only review over hooks, take/export/captions screens, record/prepare screens, monetization flows, the server and the AI Studio client; finders read the round 2-6 rows first so nothing is re-reported. Adversarial verifier per area: 7 findings, all confirmed; record/prepare and monetization: nothing found. Six fixed, each in its own worktree with a failing-first test and a separate review that reverted only the source to confirm it (all approved): (1) Home did not reload after orphan recovery, so 'N takes recovered' showed over a stale Recent takes list and checklist (5c34c79); (2) a double tap on Save captions went back two screens (now single-flight, 22d3410); (3) server: the two Google Play Integrity calls had no timeout, so a slow Google held Android Studio requests up to the app's 45 s, also in report mode; now 5 s each, like RevenueCat (c88dca9); (4) 'Use this opening' cut the opening at a mid-sentence ellipsis or 'Dr.' and left a fragment; an ellipsis now ends it only before a capital, a line break or the end (never in Hebrew/Arabic), and only known abbreviations keep a '.' inside it, so 'Hi.' and 'No.' still end it (91f83b2, 7ec961a); (5) AI Studio on an empty script offered Run and then said 'check the fields'; Run is off with a hint, and script_required has its own message in 7 languages (9ea2eb3); (6) the per-IP and unverified-device daily caps returned 429 rate_limited and the app said 'wait a moment'; they now return daily_limit with 'resets tomorrow' copy, the provider 429 stays rate_limited (94aeb2c). Not fixed, founder decision F21: rewrite tools accept 12,000 characters but every reply has max_tokens 4000, so a long (especially Hebrew) rewrite is cut or times out and the credit is kept. Jest 2699 tests (185 suites), server Vitest 153; none of it checked on a phone. |
| CI on 313c442 (2026-12-21) | promptly-ci run 50714982567: every job green (js, android, ios-build, ios-e2e, android-e2e, -extra, both -wide, android-upgrade, frame-play). Contains round 5, its follow-ups (aa31277) and the host-tools fix (313c442). android-e2e job 156500746043: `host tools: ready (install took 20s; waited 0s here)`, gated camera-05-export PASS and selftest PASS. ios-e2e job 156499659524: 09-settings-privacy PASS (37 s, gating), Hebrew 01, 06, 07, 10 and 15 PASS, Hebrew 07 on its first try (fourth run in a row), no NEAR-TIMEOUT or SLOW-TAP lines. Round 6 (c11a9d1) is in the next run. |
| Bug hunt round 6 (2026-12-21) | Read-only review workflow over six areas no earlier round covered (settings, script import and editor, diagnostics and startup, speech and mic, store review and analytics delivery, platform and files). Each finder was followed by an adversarial verifier: 5 findings, 4 confirmed, 1 uncertain but fixed (the mechanism is real). Settings, diagnostics/startup and the store review prompt: nothing found. Each fix was made in its own worktree with a test that fails without it, then reviewed by a separate agent, which reverted only the source files to confirm the test fails (all approved). (1) Import: the picker's `text/*` let RTF, HTML, XML and CSV through (iOS public.text, TextEdit saves .rtf by default), and the markup became the script body with 'Script.rtf' as the title; `importTextFile` now refuses known non-plain-text extensions and RTF/HTML content under any name with the existing 'not plain text' message (a398932). (2) Editor: clearing the title stored '' (blank Library row, Home card and a11y label), and a Blank script whose typed title was cleared survived Back as an empty row; a blank title now returns to the automatic title and the empty-script discard works again (5fd326c, plus the move sheet heading in c11a9d1). (3) Speech locale: `canonicalSpeechLocale` upper-cased the script subtag ('zh-Hans-CN' -> 'zh-HANS-CN'), which iOS speech recognition rejects, so Voice Follow and captions failed for Chinese (and other script-tagged) device languages; the script is dropped, Chinese gets a region from it (Hans -> CN, Hant -> TW), extensions are ignored, and values older builds saved are repaired at startup (d9cb8bf, c11a9d1). (4) Analytics: one hung POST (RN's Android fetch has no timeout) latched the batcher for the session and the queue dropped events; each send is now bounded at 15 s, counts as a failure, and the fetch is aborted (a08790c). (5) Free space: iOS returns null for an unknown free space and callers read it as 0, so recording could be blocked as 'storage full'; anything but a finite non-negative number now reads as unknown (b8d2425). Jest only: 2684 app tests (184 suites) pass locally. None of it checked on a phone. |

---

## Wave 1: release configuration, CI evidence and silent data-loss paths

The highest-risk gaps for launch. Today the binary sent to the stores would have burn-in ON. A hidden menu can turn burn-in on in production. The review notes misstate the app. Several storage failures are silent. CI is also cancelling runs, so the 12-13 commits have no CI evidence.

### B1. Confirm CI on HEAD (0b45ee4, which contains 8523b6b to 0b45ee4) and fix any red job
- Area: ci · Size: S · Scouts: plans
- Why: The 2026-12-13 checklist row says "CI on 8523b6b: pending". Commits 8523b6b, eabfecc and ee97b25 have **no check runs at all** (checked today with `gh api …/commits/<sha>/check-runs`), probably because of the run-level concurrency cancellations in B2. At the time of writing, HEAD 0b45ee4 had js passed, and android and ios still running.
- Evidence: `QUALITY_CHECKLIST.md:37`; `gh api` check-runs output for 8523b6b, eabfecc, ee97b25 (empty) and 0b45ee4 (js success, android and ios in progress).
- Verify: js, android, android-e2e and ios all green on 0b45ee4 or a later commit. Fix any red job test-first. Update `QUALITY_CHECKLIST.md:37` with the run ID.
- Parallel: read-only until a failure needs a fix. Run it first.

### B2. Move CI concurrency from the whole run to the iOS job
- Area: ci-throughput · Size: S · Scouts: ci-e2e
- Why: `group: promptly-ci-<ref>` with `cancel-in-progress: false` queues whole runs, and a newer push cancels the queued one. 11 of the 15 runs listed were cancelled, and three 12-13 commits got no CI result (B1). The JS and Android feedback waits behind a 2 h iOS job.
- Evidence: `.github/workflows/promptly-ci.yml:13-15` (checked).
- Verify: push twice in a row. The second run's js and android jobs start at once and only its iOS job waits.
- Parallel: touches `.github/workflows/promptly-ci.yml`, so it conflicts with B3 and B5. Do B2 before B3.

### B3. Split the iOS CI job into ios-build and ios-e2e
- Area: ci-perf · Size: M · Scouts: ci-e2e
- Why: The iOS job ran for 112, 115 and 119 min against a 120 min timeout (build about 43 min, flows about 71 min). One slow runner means a timeout with no diagnostics. A separate e2e job could also be re-run without a rebuild.
- Evidence: `promptly-ci.yml:151-153` (`timeout-minutes: 120`, checked), `:186-195`, `:207-303`; job timings in run 48420218949.
- Verify: on push, both jobs finish well under their own timeouts, and ios-e2e downloads `promptly-ios-sim-app` from the same run.
- Parallel: `promptly-ci.yml`. Do it after B2. It conflicts with B5, B26, B27 and B58.

### B4. Store release builds must build with burn-in OFF and no AI URL, with a guard test on eas.json
- Area: release-config · Size: M · Scouts: docs, ci-e2e (×2), launch-ops, plans (support e-mail guard)
- Why: The only routes to the stores (`promptly-testflight.yml --profile testflight` and `promptly-play.yml --profile play`) build with profiles that set `EXPO_PUBLIC_FLAG_BURN_IN=on`. No workflow builds the `production` profile. The public binary would therefore have burn-in and the caption-style Pro perks, against the founder's decision. `storeClaims` checks `production` by default, which is not the profile that gets submitted. The Data safety and App Privacy answers also depend on no store profile setting `EXPO_PUBLIC_AI_BASE_URL`.
- Evidence: checked `eas.json`: development, preview, testflight and play all set `EXPO_PUBLIC_FLAG_BURN_IN: on`, and production has no env. `promptly-testflight.yml:187,202`; `promptly-play.yml:153,161`; `scripts/storeClaims.js:5`; `docs/launch/data-safety-android.md:8-16`; `release-day-runbook.md` hotfix step 4.
- Do: add release profiles (or a workflow input) that build with burn-in off and no AI URL. Keep a beta profile with burn-in on for testers if wanted. Make the workflows take the profile as an input that defaults to release. Add a Jest guard in `scripts/__tests__/` that parses eas.json and fails when a release profile sets burn-in on or `EXPO_PUBLIC_AI_BASE_URL`, or resolves an empty support e-mail (the `config.ts:36` fallback already gives the founder's address, so this guard only catches a regression). Update the runbook and beta-kit.
- Verify: the guard test fails on the current eas.json (seen red), then passes. `node scripts/storeClaims.js <release-profile> --site` gives 0 conflicts. CI green. **Not autonomous:** dispatching the build or upload.
- Parallel: `eas.json`, `.github/workflows/promptly-{testflight,play}.yml`, `scripts/__tests__/`, `docs/launch/release-day-runbook.md`. Coordinate with B6 (eas.json env).

### B5. Make storeClaims a gating CI check (a Jest test over the real texts plus a js-job step)
- Area: ci-checks · Size: S · Scouts: plans, ci-e2e, launch-ops
- Why: The "0 conflicts" result is only produced by hand (runbook T-1). `storeClaims.test.js` unit-tests `conflicts()` but never checks the real `store/` texts, site pages or screenshot captions. One copy edit could bring back burn-in or AI promises (App Review 2.3.1).
- Evidence: checked that no workflow and no package.json script references storeClaims; `scripts/__tests__/storeClaims.test.js:53-57`; `QUALITY_CHECKLIST.md:37`.
- Verify: a new Jest test loads the env of the production and release profiles (from B4) and expects `[]` from storeTexts, site and shot texts. A js-job step runs the CLI for each store profile. Add a deliberate burn-in phrase, see the job go red, then revert it.
- Parallel: `scripts/__tests__/storeClaims.test.js`, `promptly-ci.yml` (js job). Do it after B4 and after B3, which touches the same file.

### B6. Compile the hidden Diagnostics burn-in override out of production builds
- Area: app-review risk / founder decision · Size: S · Scouts: launch-ops
- Why: Five taps on the version open Diagnostics, where any user can set burn-in to "on". `effectiveFlags()` then turns burn-in on in the production build. This breaks the founder's decision and is an undisclosed hidden feature (guideline 2.3.1).
- Evidence: checked `src/services/diagnosticsOverrides.ts:77-78` (`effectiveFlags` applies `o.burnIn`); `src/app/settings/index.tsx:91-92` (5-tap entry, checked); `src/app/settings/diagnostics.tsx:252-256`.
- Verify: a unit test shows `effectiveFlags()` ignores a stored `burnIn:'on'` when the build-time override flag is unset. A render test shows no override control on Diagnostics when the flag is off. Set the override flag only in the development, preview and beta profiles.
- Parallel: `src/services/diagnosticsOverrides.ts`, `src/app/settings/diagnostics.tsx`, `eas.json` (coordinate with B4).

### B7. Hide the analytics toggle while no provider is configured, and stop store copy from promising opt-in analytics
- Area: privacy consistency (5.1.1) · Size: S · Scouts: launch-ops
- Why: Settings › Privacy always shows "Share anonymous usage statistics", but no provider exists, so the toggle does nothing. The App Privacy answers say no analytics data is collected. On 12-13 every other production-off feature was hidden, and this one was missed.
- Evidence: checked `src/app/settings/privacy.tsx:156-166` (toggle rendered unconditionally); `src/services/analyticsTransport.ts:4`; `store/metadata/en-US/description.txt:27` and the other descriptions; `docs/launch/app-review-notes.md:39-40`.
- Verify: the toggle renders only when `resolveAdapter()` returns an adapter (render test). Update the 4 store descriptions, `storeMetadata.test.js` and storeClaims.
- Parallel: `src/app/settings/privacy.tsx` (conflicts with B19), `store/**/description.txt`, `docs/launch/app-review-notes.md` (conflicts with B8, so do B7 first).

### B8. Rewrite the App Review notes to match the launch build, with a test
- Area: store-copy · Size: S · Scouts: docs, launch-ops
- Why: The paste block says "Delete all my data removes everything", but the approved policy keeps the trial counter and the anonymous purchase ID. It says "a few" free takes instead of 10. It omits the anonymous purchase ID row, iPad support, the fact that Pro unlocks only unlimited Voice Follow in this build, and the Diagnostics screen (if any part of it stays reachable after B6).
- Evidence: `docs/launch/app-review-notes.md:26-27,39-41`; `src/localization/en.ts:562` (deleteAllConfirm); `entitlements.ts:104` (`freeVoiceFollowSessions: 10`).
- Verify: a Jest test reads the notes block and checks it is ≤ 4000 chars, that every quoted UI label exists in `en.ts`, and that the free-take number equals `LIMITS.freeVoiceFollowSessions`.
- Parallel: `docs/launch/app-review-notes.md`, `scripts/__tests__/`. Do it after B6 and B7.

### B9. Apply the approved "stored on your phone" wording everywhere it is still "stays on your device"
- Area: privacy wording · Size: S · Scouts: launch-ops
- Why: The founder approved "stored on your phone" (with the backups disclosure). Screenshot captions, the iOS camera permission text, the review notes and the support page still say the old claim, which is inaccurate now that Android backup is on.
- Evidence: `scripts/store-screenshots/manifest.json:31-32`, `manifest-simulator.json:25-26`; `app.json` `NSCameraUsageDescription`; `locales/en.json:4` (and the other 6 locales); `apps/promptly/support/index.html:90`.
- Verify: a test greps that no `stay(s)? on your (device|phone)` (or the Hebrew equivalent) is left in `store/`, `scripts/store-screenshots/*.json`, `locales/` or `apps/promptly`. Strings are updated in all 7 locales. B23 re-shoots the screenshots.
- Parallel: `locales/*.json`, `app.json` (not `ios/`), `scripts/store-screenshots/*.json`, `apps/promptly/support/`. Conflicts with B8 on the review notes, so do it after B8.

### B10. Check that the privacy, terms and support URLs are actually served
- Area: store-readiness · Size: S · Scouts: plans
- Why: The app and App Store Connect need live legal URLs. This was never checked, because github.io cannot be reached from the container.
- Evidence: `docs/launch/submission-open-items.md` ("Verify: Legal pages are live"); `src/services/config.ts:36-39`.
- Verify: `gh api repos/{owner}/{repo}/pages` and `pages/builds/latest` report status `built`, or a small CI job curls the three URLs and expects 200. Record the result in submission-open-items.
- Parallel: read-only, or a new tiny workflow file.

### B11. Library: catch errors from folder and script actions
- Area: client/error-handling · Size: S · Scouts: code, product-ux
- Why: `act()` has no try/catch. If favorite, duplicate, move, rename, delete or create-folder fails, the promise rejection goes unhandled: the sheet closes, nothing changes, no message is shown and nothing is logged.
- Evidence: checked `src/app/scripts/index.tsx:131-135`.
- Verify: in `src/app/__tests__/folders.test.tsx`, a rejecting `scripts.update` or `folders.rename` gives `Alert.alert(t('errors.generic'))` and a `logDiagnostic('storage', …)` entry.
- Parallel: `src/app/scripts/index.tsx`. Conflicts with B12, so do it before B12.

### B12. Takes list and Library: show loading and error states instead of an empty list
- Area: client/error-handling · Size: S · Scouts: code, product-ux
- Why: Both screens drop `error` from `useFocusData`. A SQLite failure shows "No takes yet" or an empty library, which looks like data loss. A slow device shows a blank list. Home already handles this.
- Evidence: checked `src/app/takes.tsx:57`; `src/app/scripts/index.tsx:118`; compare `src/app/index.tsx:36,119`.
- Verify: Jest tests where a rejecting `listSummaries()` or `scripts.list()` shows the error text plus a Retry button (not `takes.empty`), and a pending one shows DelayedLoading. CI Maestro flows 02 and 13 stay green.
- Parallel: `src/app/takes.tsx`, `src/app/scripts/index.tsx`. Do it after B11.

### B13. Script editor: handle a failed load, and say "Not saved" when autosave keeps failing
- Area: client/error-handling · Size: M · Scouts: code (×2), product-ux (×2)
- Why: The loader is a `void (async…)()` with no catch. If it throws, `loaded` stays false and the inputs stay disabled and empty forever. When `flush()` fails, the indicator stays on "Saving…" forever and the failure reaches only the `__DEV__` console, so a user can leave thinking the script was saved.
- Evidence: `src/app/scripts/[id].tsx:83-149` (no catch; `editable={loaded}` at :414,:460), `:150-168` (catch only re-marks dirty), `:439` (saved and saving states only).
- Verify: Jest: a rejecting `scripts.get` shows an error and Retry, and logs `editor_load_failed`. A rejecting `scripts.update` shows the new "Not saved, retrying" label (all 7 locales, enforced by i18n key parity) and logs `script_save_failed`. A later success shows "Saved".
- Parallel: `src/app/scripts/[id].tsx`, `src/localization/*.ts`. Conflicts with B36 and B42 on locale files, so merge carefully.

### B14. Record screen: show not-found instead of recording under a blank prompter
- Area: client/error-handling · Size: S · Scouts: code, product-ux
- Why: If the script read fails or the script was deleted (deep link or stale route), the screen sets the script to `''` and still lets the user record. Prepare already shows "missing" in this case.
- Evidence: `src/app/record/[id].tsx:176-189` (`.catch(() => setScript(''))`), `:306`; compare `src/app/prepare/[id].tsx:56-61,124-133`.
- Verify: `record.test.tsx`: rejecting or missing script shows the notFound state and Back, and logs `record_script_load_failed`. B33 adds a deleted-ID case to flow 14.
- Parallel: `src/app/record/[id].tsx`.

### B15. Version history (Studio screen while AI is off): handle a failed load
- Area: client/error-handling · Size: S · Scouts: code
- Why: With AI off, `studio.tsx` is the editor's Versions screen. Its loader has no catch, so a storage error gives an unhandled rejection and a misleading "No versions".
- Evidence: `src/app/studio.tsx:66-72`, production branch `:145-158`.
- Verify: `studioScreen.test.tsx`: a rejecting `listVersions` shows an error, not `studio.noVersions`, and logs a diagnostics entry.
- Parallel: `src/app/studio.tsx`.

### B16. Bootstrap: write start-up failures to the diagnostics log
- Area: client/error-handling · Size: S · Scouts: code
- Why: Failures in settings persistence, storage open, orphan recovery, purge of deleted scripts and export cleanup are swallowed, so neither the support report nor the diagnostics screen shows them. Branch coverage of `useBootstrap` is 56.9%.
- Evidence: `src/hooks/useBootstrap.ts:97` (`kv.set(...).catch(() => {})`), `:106-108`, `:152-153`, `:158`, `:161-163`.
- Verify: extend `useBootstrap.test.tsx` so each dependency rejects and the log entry is asserted. Branch coverage goes above 75%.
- Parallel: `src/hooks/useBootstrap.ts`. Conflicts with B18 and B19, so do B16, then B18, then B19.

### B17. Orphan recovery: one unreadable file must not abort recovery of every take (plus files.ts tests)
- Area: client/data-safety · Size: S · Scouts: code (×2)
- Why: `f.info()` runs inside a filter with no per-entry try. One entry that throws makes `findOrphanRecordings` throw, and then zero takes are recovered. `cleanExports` has the same pattern. `adoptRecording` (copy then delete of a finished take), `wipeLocalFiles`, `cleanExports`, `recordingNameIfInside` and `fileSizeAt` have no direct tests.
- Evidence: checked `src/services/files.ts:158-169` (`f.info()` at :162 not guarded), `:193-204`; `files.test.ts:2` imports only 4 functions.
- Verify: `files.test.ts`: when one fake File's `info()` throws, the other orphans are still returned and the other old exports are still deleted. `adoptRecording` keeps the source when the copy is 0 bytes. `wipeLocalFiles` counts failures. `cleanExports` never touches recordings. Coverage of files.ts goes above 90%.
- Parallel: `src/services/files.ts`, `src/services/__tests__/files.test.ts`. B19 also edits `cleanExports`, so do B17 first.

### B18. Make kv.increment atomic and type-safe (it holds the free Voice Follow counter)
- Area: client/data-safety · Size: S · Scouts: code
- Why: `increment()` reads, adds and writes in separate steps. A corrupt stored value becomes a string (`'x' + 1`). Bootstrap passes the unvalidated value to `setUsage`, so the 10-take trial can show wrong counts.
- Evidence: checked `src/storage/repositories.ts:572-577`; `src/hooks/useBootstrap.ts:78,89`.
- Verify: `repositories.test.ts`: with stored `'"abc"'`, `-3` and `1e309`, increment returns a finite non-negative integer. Two concurrent increments give +2 (a single UPSERT with CAST). A bootstrap test treats a corrupt value as 0.
- Parallel: `src/storage/repositories.ts`, `src/hooks/useBootstrap.ts`. Do it after B16.

### B19. Backup export: log failures, and delete the plain-text backup at the next launch
- Area: client/privacy · Size: S · Scouts: code
- Why: Export failures show an alert but are not logged. The backup JSON, which holds every script in plain text, stays in `cache/exports` until a launch at which it is more than 24 h old.
- Evidence: `src/app/settings/privacy.tsx:81-83`; `src/services/backupExport.ts:15-19`; `src/hooks/useBootstrap.ts:160`.
- Verify: test that the failure logs `backup_export_failed`, and that `cleanExports` removes `backup_*.json` of any age at the next launch but not during the session (a share sheet may still be using it).
- Parallel: `privacy.tsx` (after B7), `files.ts` (after B17), `useBootstrap.ts` (after B18).

---

## Wave 2: store assets, App-Review-facing copy and support readiness

### B20. Store screenshots workflow: apply the CocoaPods GitHub-token workaround
- Area: ci-robustness · Size: S · Scouts: ci-e2e
- Why: Since 2026-12-06, anonymous clones of PurchasesHybridCommon get an auth prompt. promptly-ci works around it with a token. The screenshots workflow still runs a plain `pod install` and will fail the same way.
- Evidence: checked `promptly-ci.yml:180-181` vs `promptly-store-screenshots.yml:46` (plain `pod install`).
- Verify: dispatch the workflow (not a release workflow) and check that Pod install succeeds.
- Parallel: `.github/workflows/promptly-store-screenshots.yml`. Conflicts with B21 to B23, so do them in sequence.

### B21. Frame 13-inch iPad screenshots and capture a Hebrew iPad set
- Area: store-assets · Size: M · Scouts: plans, docs, ci-e2e, launch-ops
- Why: iPad is supported, so App Store Connect needs 13" iPad shots in every listed language. CI captures iPad raws in English only. `frame.py` has no iPad size, and the frame job passes only `ios-6.9 ios-6.5`. An earlier iPad run also timed out once.
- Evidence: checked `scripts/store-screenshots/frame.py:47-52` (SIZES has no iPad); `promptly-store-screenshots.yml:98` (`run_lang ipad-en` only), `:141`; `scripts/store-screenshots/README.md:63`.
- Verify: confirm the 13" size (2064×2752) on Apple's public "Screenshot specifications" page and add `ios-13` to SIZES. Add `run_lang ipad-he` and frame the iPad raws. The framed artifact contains `*/ios-13/*.png` at the exact pixel size for en and he, and the iPad job finishes within its timeout.
- Parallel: `frame.py`, `promptly-store-screenshots.yml`. Do it after B20.

### B22. Store screenshots: assert 5 files per set and exact Apple sizes
- Area: artifact-checks · Size: S · Scouts: ci-e2e
- Why: The job passes if any `store-*.png` exists. A failed Hebrew or iPad run only prints "failed", so a partial set can ship. Sizes are printed but never compared.
- Evidence: `promptly-store-screenshots.yml:229-233,259,263` (line numbers per the scout).
- Verify: the job fails when en, he, ipad-en or ipad-he does not have 5 files, or a size is not on the allowed list for its device class. A normal dispatch stays green.
- Parallel: `promptly-store-screenshots.yml`. Do it after B21.

### B23. Re-run the store screenshots for the changed welcome screen and review the framed set
- Area: store-assets · Size: S · Scouts: plans, docs, launch-ops
- Why: Shot 1 (welcome) is stale after the 12-13 copy change. The last reviewed run (48418593763, commit dda57bb) predates it. B9 also changes caption wording.
- Evidence: `docs/launch/report-2026-12-13-he.md:72`; `docs/launch/screenshots-and-preview-2026-12-08.md` §4.
- Verify: dispatch on the current commit. The welcome previews match the `en.ts` and `he.ts` onboarding strings. Add a §5 review table (EN and HE, 6.9", 6.5" and 13" iPad; check RTL and truncation).
- Parallel: doc plus a workflow dispatch. Do it after B9 and B20 to B22.

### B24. Frame the Play phone screenshots in CI and assert Play's rules
- Area: store-assets · Size: S · Scouts: plans, docs, ci-e2e (×2), launch-ops
- Why: promptly-ci already captures raw Play shots in en and he (`hebrew-android.sh:39` calls `play-store-android.sh he`, checked), but nothing frames them with `play-phone`. The 2:1 maximum ratio, the 320 to 3840 px side limits and the minimum count are only echoed, never asserted.
- Evidence: `.github/scripts/play-store-android.sh:25-43`; `frame.py` `play-phone` (checked); no framing job for Play.
- Verify: a frame-play job (after android-e2e) uploads `promptly-play-screenshots-framed`. A check script counts at least 2 files per language (expect 5) and checks W/H, emitting `::error::` on a violation. Current runs pass.
- Parallel: `.github/scripts/play-store-android.sh`, a new job in `promptly-ci.yml`. Do it after B3.

### B25. Update the screenshot and preview plan to match the production build and manifest.json
- Area: docs/launch · Size: S · Scouts: docs, launch-ops
- Why: Shot 5 ("styled caption on the video") and the preview at 16-21 s ("pick a style") cannot be captured from the production build, and would mislead if taken from a burn-in build. The doc lists 7 shots while the manifest has 5, and the shot-1 headline differs.
- Evidence: `docs/launch/screenshots-and-preview-2026-12-08.md:24,46`; `scripts/store-screenshots/manifest.json`.
- Verify: the doc matches the manifest one to one, and storeClaims (B43) finds no style or burn-in words in it.
- Parallel: the doc only.

### B26. Native-only libraries in the open-source licenses screen
- Area: compliance · Size: M · Scouts: plans, docs
- Why: `licenses.json` lists 82 npm packages. Native SDKs (RevenueCat native, Media3, CameraX, folly, boost, glog, fmt) are missing, and the dependency audit says to add them before public release.
- Evidence: `docs/security/dependency-audit.md:19-21`; `scripts/licenses.js:9-10`; `src/generated/licenses.json`.
- Verify: a CI step after prebuild (inside the runner, not committed) collects Podfile.lock and Gradle dependency licenses into a generated file that the screen shows. `licenses.test.tsx` asserts that a few known native names are present.
- Parallel: `scripts/licenses.js`, `src/generated/`, `src/app/settings/licenses.tsx`, a CI step.

### B27. CI check that the iOS privacy manifest matches app.json and the App Privacy answers
- Area: privacy manifest · Size: S · Scouts: launch-ops
- Why: Nothing in CI or the tests references PrivacyInfo or NSPrivacy. App Privacy Note L asks that the label and `NSPrivacyCollectedDataTypes` stay in sync.
- Evidence: `docs/launch/app-privacy-ios.md:70` and §3; `app.json` `ios.privacyManifests`.
- Verify: a Jest test compares `app.json` privacyManifests with the §3 JSON and the "Collected? Yes" rows. A CI step after prebuild runs `plutil` on the generated `PrivacyInfo.xcprivacy` (read-only) and diffs it.
- Parallel: `scripts/__tests__/`, an iOS CI step (after B3).

### B28. Extend storeClaims to the review notes, TestFlight notes, localized drafts and five more languages, and flag "AI" and trademarks
- Area: store metadata QA · Size: M · Scouts: launch-ops, docs (ASO rule)
- Why: `storeTexts()` skips `store/testflight/` and `docs/`, so the review notes and the es/pt/fr/de/ar drafts are never checked. The burn-in and AI regexes know only English and Hebrew words.
- Evidence: `scripts/storeClaims.js:27,29,58`; `docs/launch/store-listing-localized-draft.md`.
- Verify: per-language positive and negative unit samples. Running against the production or release profile gives 0 conflicts. what_to_test is checked against the beta profile env.
- Parallel: `scripts/storeClaims.js` and its test. Do it after B5.

### B29. Keywords: stop repeating name and subtitle words, remove trademarks, drop "AI" from the ASO docs
- Area: store-copy · Size: S · Scouts: docs, launch-ops
- Why: The EN keywords start with "teleprompter", which is already in the name and subtitle (13 wasted characters). The HE keywords repeat "טלפרומפטר". `tiktok` is a third-party trademark (guideline 2.3.7). The ASO docs recommend "AI Teleprompter" while AI is off.
- Evidence: checked `store/metadata/en-US/keywords.txt` (`teleprompter,…,tiktok,…`); `store/metadata/he/keywords.txt`; `docs/research/aso-keywords.md:45,47`; `docs/business/name-candidates-2026-12-08.md:90-91`.
- Verify: quote the 2.3.7 wording from Apple's public guidelines page. A `storeMetadata.test.js` case checks that no keyword appears as a whole word in the same locale's name or subtitle, that length is ≤ 100, and that there is no `ai` or known trademark (rule added in B28).
- Parallel: `store/metadata/*/keywords.txt`, `docs/research/aso-keywords.md`, `scripts/__tests__/storeMetadata.test.js`.

### B30. Paste-ready files for the missing store fields: URLs, copyright, categories, Play contact
- Area: store metadata · Size: S · Scouts: launch-ops
- Why: App Store Connect requires a Support URL and Privacy URL per locale, a category and copyright. Play needs a category, contact e-mail, website and privacy URL. None of these is drafted, so they would be improvised on submission day.
- Evidence: `store/metadata/en-US` has 5 files; `src/services/config.ts:36-39`.
- Verify: add `support_url.txt`, `marketing_url.txt`, `privacy_url.txt` and `copyright.txt` per locale, plus a categories note marked as a recommendation. A test checks the URLs equal the `config.ts` defaults. Copyright uses the name already in the site footer, not a new legal entity.
- Parallel: `store/metadata/*`, `store/play/*`, `storeMetadata.test.js` (conflicts with B29, so do them in sequence).

### B31. TestFlight "What to Test" for the build actually distributed
- Area: beta copy · Size: S · Scouts: launch-ops, docs (B4 follow-up)
- Why: Step 4 tells testers to turn on "Burn captions into video", which does not exist in a production-profile build. The notes never ask testers to count the 10 free takes or to check an iPad.
- Evidence: `store/testflight/what_to_test.en-US.txt:10-11` (and `he`).
- Verify: add a production-profile variant (EN and HE). `storeMetadata.test.js` checks length, and storeClaims (B28) checks the variant against the release env.
- Parallel: `store/testflight/`. Do it after B4.

### B32. Voice Follow trial copy: the exact count, and an explanation when the 10 takes are used up
- Area: copy / monetization UI · Size: S · Scouts: product-ux (×2)
- Why: The setup tip says "free for a few takes", but the founder fixed the number at 10. When the trial runs out, nothing explains why the mode is back to Timed. A branch at `prepare/[id].tsx:223` is dead code.
- Evidence: checked `src/localization/en.ts:78` (`setupVoiceTrial: '…free for a few takes.'`); `src/app/prepare/[id].tsx:99,221-229`; `entitlements.ts:104`.
- Verify: the tip interpolates `{n}` from LIMITS. With usage = 10, a Jest test shows the new `prepare.voiceTrialUsed` caption. The dead ternary is removed. i18n parity holds across 7 locales.
- Parallel: `src/localization/*.ts` (conflicts with B13 and B42), `src/app/prepare/[id].tsx`.

### B33. Paywall closes after a successful restore; the Subscription screen shows Restore and free usage
- Area: monetization UI · Size: S · Scouts: product-ux (×2)
- Why: After a restore that finds Pro, the user stays on a paywall that still sells the plan they own. After a reinstall, Settings › Subscription shows only "Upgrade". Restore is hidden inside the paywall, and free users cannot see how many Voice Follow takes are left.
- Evidence: `src/app/paywall.tsx:105-123`; `src/app/settings/subscription.tsx:147-160`.
- Verify: in `paywallRestore` tests, isPro true leads to `router.back()` after the announcement. A subscription render test shows "n of 10 free Voice Follow takes left" and a Restore button that reuses `purchases.restore`.
- Parallel: `src/app/paywall.tsx`, `src/app/settings/subscription.tsx`, locales.

### B34. Prefill the support e-mail with the app version and OS, and handle a missing mail app
- Area: support · Size: S · Scouts: product-ux, launch-ops
- Why: `mailto:` opens with no subject or body. If no mail client is set up, as on many App Review devices, `openURL` rejects silently and nothing happens.
- Evidence: checked `src/app/settings/help.tsx:22`.
- Verify: Jest: `Linking.openURL` is called with an encoded subject and version, OS and locale lines, and no script text. On rejection, the screen shows the address with a Copy button. The user sends the e-mail themselves, so no new processor is involved.
- Parallel: `src/app/settings/help.tsx` (conflicts with B36 and B41).

### B35. Local diagnostics: record render crashes, global JS errors, purchase failures, per-action codes and corrupt captions JSON
- Area: diagnostics (local only) · Size: M · Scouts: launch-ops (×2), code (×2)
- Why: There is no crash reporter. The root ErrorBoundary writes nothing to `diagnosticsLog`. There is no global error handler. Purchase failures go only to the no-op analytics sink. `useSingleFlight` logs every failure as `action_failed`. Corrupt `captions_json` silently looks like "no captions".
- Evidence: `src/app/_layout.tsx:66-69`; `src/services/diagnosticsLog.ts:10`; `src/app/paywall.tsx:93-116`; `src/hooks/useSingleFlight.ts:26`; `src/storage/repositories.ts:402-409`.
- Verify: add the sources `render`, `js` and `purchase`. Messages go through `sanitizeMessage`, and a test shows script text in an error is redacted. A cancelled purchase is not logged. `once(fn, 'create_script')` codes are asserted in `useSingleFlight.test.tsx`. A corrupt captions row gives a log entry and `cues === null`.
- Parallel: `src/services/diagnosticsLog.ts`, `_layout.tsx`, `paywall.tsx` (do it after B33), `useSingleFlight.ts` and its call sites, `repositories.ts` (do it after B18).

### B36. A copyable technical report in Help that does not need the hidden menu
- Area: support · Size: S · Scouts: launch-ops
- Why: The report with the local error log is reachable only through the hidden Diagnostics screen. After launch, support depends on it, because there is no crash reporter.
- Evidence: `src/app/settings/index.tsx:91-92`; `store/testflight/what_to_test.en-US.txt:3-4`.
- Verify: Help gets a "Copy technical report" row (the same sanitized report, without override controls), with a render test. The support FAQ (B40) mentions it.
- Parallel: `src/app/settings/help.tsx`. Do it after B34 and B35.

### B37. Launch docs refresh, part 1: make the docs agree with the 12-13 decisions
- Area: docs/launch · Size: M · Scouts: docs (×6), launch-ops, plans
- Why: Release-day documents contradict decisions already made, and anyone following them would be misled:
  - the runbook says storeClaims shows "today: 4" conflicts (it is 0) and that the support e-mail is open;
  - `release-checklist-he.md` dates from 28.11;
  - `submission-open-items.md` and `decisions-2026-12-06.md` §5 and §6 list iPad, the support e-mail and "3 free takes" as open;
  - the compliance checklist cites the removed `benefit4` and an empty support e-mail;
  - security review rows L6 and I2 are still open;
  - the store-readiness row in `QUALITY_CHECKLIST` is stale;
  - "3 free takes" also survives in `revenue-levers`, `launch-plan` and `competitor-scan`.
- Evidence: checked that `grep "3 free|3 Voice Follow|of 3 free"` hits `docs/launch/decisions-2026-12-06.md`, `docs/business/revenue-levers-2026-12-07.md` and `docs/research/2026-12-competitor-scan.md`. Also `release-day-runbook.md:19-23`; `store-compliance-checklist.md:20-25,51,58-59,79-80`; `docs/security/review-2026-12-09.md:38,40`; `QUALITY_CHECKLIST.md:83-84`.
- Verify: no doc left says "3 free", "today: 4" or "supportsTablet … founder's call", except historical notes marked as such. Every DONE row in the compliance checklist cites a file:line. Each decided section ends with a dated "Decided 2026-12-13" line.
- Parallel: `docs/launch/*`, `docs/security/review-2026-12-09.md`, `QUALITY_CHECKLIST.md` (conflicts with B1, so do B1 first).

### B38. Fill the gaps in the release-day runbook
- Area: release-day runbook · Size: S · Scouts: launch-ops
- Why: The runbook has none of the following:
  - a checklist of App Store Connect and Play fields;
  - an iPad check on day 0;
  - a step confirming the submitted build came from the release profile (burn-in off);
  - numeric Play vitals thresholds for the 20 → 50 → 100% rollout;
  - a monitoring routine for days 1-7.
- Evidence: `docs/launch/release-day-runbook.md:17-44`.
- Verify: add the sections, with thresholds cited from Google's public Android vitals page. Every field in the checklist points to a paste-ready file (B30).
- Parallel: `docs/launch/release-day-runbook.md`. Do it after B4 and B37.

### B39. Support reply templates: fix #8 and add free-takes, captions-in-video and deletion replies
- Area: support · Size: S · Scouts: docs, launch-ops
- Why: Reply #8 ("no account or cloud copy") contradicts the disclosed iCloud and Android backups, and misses restore-from-backup as a recovery route. There are no templates for "my free takes ran out", "how do I get captions into the video" (SRT) or "delete my data". `privacy-consistency` still calls the deletion procedure open.
- Evidence: `docs/launch/support-replies.md:79-86`; `docs/launch/data-deletion-runbook.md:133`; `docs/launch/privacy-consistency-2026-12-10.md:57-58`.
- Verify: new EN and HE sections in the existing format, with gender-neutral Hebrew. The wording matches `apps/promptly/privacy/index.html:67`.
- Parallel: `docs/launch/support-replies.md`, `privacy-consistency-2026-12-10.md`.

### B40. Support site: Hebrew support page and the missing FAQ topics
- Area: support site · Size: M · Scouts: launch-ops
- Why: Hebrew is the primary market, but there is no Hebrew support page. The English FAQ does not answer the most likely launch questions: SRT into an editor, the 10 free takes, server-side deletion using the purchase ID, iPad, and what backups contain.
- Evidence: `apps/promptly/` (only `he/index.html`); `apps/promptly/support/index.html`; `apps/promptly/privacy/index.html:99`.
- Verify: add `apps/promptly/he/support/index.html` (RTL, hreflang pair) and the new entries in both languages. `storeClaims --site` gives 0 conflicts. A link check or test shows the hreflang links resolve. Nothing is deployed beyond the normal Pages build.
- Parallel: `apps/promptly/support/`, `apps/promptly/he/`. Conflicts with B9 on the support page, so do it after B9.

### B41. In-app Help FAQ: SRT use, the 10 free takes, Restore, moving to a new phone, Bluetooth mics
- Area: help / copy · Size: M · Scouts: product-ux
- Why: In production, captions leave the app only as SRT, and the FAQ never says where an SRT works. It also omits the free allowance, Restore, backup export and import, and external mics.
- Evidence: `src/localization/en.ts:588-596` (7 FAQ items).
- Verify: cite which platforms accept SRT uploads, from public docs, in `docs/research/`. Add strings in 7 locales. CI flow 12 scrolls to the new items.
- Parallel: `src/localization/*.ts` (conflicts with B13 and B32), `.maestro/12-help.yaml`.

### B42. Test plan and device matrix: the 10-take limit, iPad, production flags, purchase-ID copy
- Area: docs/testing · Size: S · Scouts: docs (×2)
- Why: There is no test-plan row for the counter reaching 10 and opening the paywall, none for iPad, none for the burn-in-off export or the device with no Voice Follow benefit, and none for copying the anonymous purchase ID. CAP-07 assumes word highlight is on sale. The device matrix has no tablet row.
- Evidence: `docs/testing/test-plan.md` (no iPad or trial rows; CAP-07 at line 34); `docs/testing/device-matrix.md:5-12`.
- Verify: new rows with IDs and pass criteria, cross-referenced from `iphone-first-test-he` and `device-smoke`.
- Parallel: `docs/testing/*`.

---

## Wave 3: CI gating and e2e coverage of the launch paths

### B43. Move the 1748-character android-e2e one-liner into `.github/scripts/android-e2e.sh`
- Area: ci-maintainability · Size: S · Scouts: ci-e2e
- Why: The whole Android e2e sequence is on one line, because the emulator runner executes each line separately. All the gating changes below are error-prone there.
- Evidence: checked `promptly-ci.yml:141`.
- Verify: the step becomes `sh ../.github/scripts/android-e2e.sh`. A CI run shows the same log sections and the same exit behaviour.
- Parallel: `promptly-ci.yml`, `.github/scripts/`. Do it after B3 and B24. It must come before B45 to B47.

### B44. Move the iOS e2e block into a script, and stop `bash -e` from aborting before diagnostics
- Area: ci-robustness · Size: S · Scouts: ci-e2e
- Why: Under `bash -e`, a failing optional command (`simctl ui appearance`, `defaults write`, `bootstatus`) ends the step before the failure screenshots, crash reports and `exit $CODE`.
- Evidence: `promptly-ci.yml:207-303` (lines 250, 256, 262-264, 291-292).
- Verify: `.github/scripts/ios-e2e.sh` uses `set +e` after the core result and `|| true` on optional steps. A forced failing simctl call still prints the diagnostics. The CI run is green.
- Parallel: `promptly-ci.yml` iOS e2e job. Do it after B3.

### B45. Promote the flows that have proved stable to gating
- Area: e2e-gating · Size: S · Scouts: plans, docs, ci-e2e (×5)
- Why: Several flows have passed in every sampled run but stay non-gating, so regressions in them stay green:
  - Android camera flows 03, 04 and 05 (11 of 11 runs);
  - Hebrew core flows 01, 06, 10 and 15 on both platforms;
  - Hebrew flow 07 on Android;
  - the Android media self-test, flow 16 plus the host check (11 of 11). `selftest-android.sh` always exits 0;
  - on iOS, only the flow 16 exit (one host check failed for missing files);
  - flows 18 and 19 after 5 consecutive passes.
- Evidence: `promptly-ci.yml:141`, `:275-281`; `.github/scripts/hebrew-android.sh:19-32`; `.github/scripts/selftest-android.sh:5,21`; `.maestro/README.md:45-48`; run logs 48206732908 to 49151135913.
- Verify: per-group exit files folded into the final exit. A deliberately broken testID in flow 05 fails android-e2e, which is then reverted. One full green run follows. Keep a tally in `docs/plans`.
- Parallel: `.github/scripts/*.sh`. Do it after B43 and B44.

### B46. Fail the Android job when our app process dies during the core suite
- Area: e2e-gating · Size: S · Scouts: ci-e2e
- Why: The suite can pass while logcat shows our process dying. Crash lines are only printed (`|| true`). `stress-camera.sh` already separates our package from system apps.
- Evidence: `promptly-ci.yml:141`; `.github/scripts/stress-camera.sh:26-30`.
- Verify: fail when there is more than 0 crash lines for our package in `e2e/logcat.txt`. Current runs stay green.
- Parallel: `.github/scripts/android-e2e.sh`. Do it after B43.

### B47. CI exercises the production flag set: same burn-in flag on Android and iOS, plus the SRT export path in e2e
- Area: coverage-asymmetry · Size: S · Scouts: ci-e2e (×2)
- Why: The Android CI build sets burn-in on and iOS does not, so the two platforms test different products. No flow touches `export-share-srt` or `export-upgrade-moment`, which are the launch export path.
- Evidence: checked `promptly-ci.yml:53` (`EXPO_PUBLIC_FLAG_BURN_IN: 'on'` on Android only); `.maestro/05-export.yaml:17-59`.
- Verify: Android CI builds without the flag (or a flow forces the override off, if B6 keeps overrides in CI builds). Flow 05 asserts `export-share-srt` is visible and `export-burn-in` is not, taps SRT, dismisses the share sheet and takes a screenshot.
- Parallel: `promptly-ci.yml` env, `.maestro/05-export.yaml`. Do it after B6 and B43.

### B48. Paywall e2e: Terms and Privacy links, Manage subscription, and the offline state
- Area: coverage-gap · Size: S · Scouts: ci-e2e (×2)
- Why: Guideline 3.1.2 requires working Terms and Privacy links on the paywall. Flow 06 taps only Restore and Close. `paywall-legal`, `subscription-manage` and `paywall-retry` are not used by any flow, and no flow runs offline.
- Evidence: `.maestro/06-paywall.yaml:10-56`.
- Verify: flow 06 (and its Hebrew run) asserts `paywall-legal`, and taps `subscription-manage` optionally and returns. An offline pass (`svc wifi disable; svc data disable`) runs 01, 06 and 13, asserts `paywall-unavailable` or `paywall-retry`, then re-enables the network.
- Parallel: `.maestro/06-paywall.yaml`, a new offline script.

### B49. A gating iPad flow: setup, record entry and paywall, in portrait and landscape
- Area: app-review risk / iPad · Size: M · Scouts: launch-ops
- Why: App Review runs the app on an iPad. The only iPad coverage is the non-gating tour, which takes screenshots only.
- Evidence: `promptly-ci.yml:287-297`; `app.json` (`supportsTablet` true, orientation `default`).
- Verify: an iPad run of 06-paywall, 11-store and the record entry (camera-unavailable path) in both orientations, gating, with failure screenshots in the artifact.
- Parallel: `.github/scripts/ios-e2e.sh`. Do it after B44.

### B50. Deep links: cover every not-found screen and add a `+not-found` route
- Area: coverage-gap · Size: S · Scouts: ci-e2e (×2)
- Why: Flow 14 covers only export and prepare. The take, captions and editor not-found states are untested. An unknown `promptly://` path shows expo-router's default "Unmatched Route" screen.
- Evidence: `.maestro/14-deep-links.yaml:19-43`; checked that there is no `+not-found.tsx` in `src/app`.
- Verify: add `src/app/+not-found.tsx` with a Home button (`notfound-home`). Flow 14 opens take, captions and scripts with missing IDs, a deleted script for record (B14), and `promptly://does-not-exist`. The Jest testID check and the Android run pass.
- Parallel: `src/app/+not-found.tsx`, `.maestro/14-deep-links.yaml` (conflicts with B62).

### B51. Permission-denied flows: camera or mic refused, and Android 13+ media permission refused
- Area: coverage-gap · Size: M · Scouts: ci-e2e, plans
- Why: `launch.yaml` always grants every permission, so the record permission screen and the media-library denial path on API 33+ are never seen in CI.
- Evidence: `.maestro/shared/launch.yaml:12-22`; `QUALITY_CHECKLIST.md:77`; `src/app/record/[id].tsx:395-406`.
- Verify: one flow launches with camera and mic denied, asserts `record-permission-allow` and `record-permission-back`, and taps back to prepare. Another flow runs `adb pm revoke` on the READ_MEDIA permissions, saves to Photos, and asserts a graceful message with no crash. Both run on the emulator, non-gating at first.
- Parallel: new `.maestro` flows, `.github/scripts/android-e2e.sh`.

### B52. Upgrade-path e2e: install the previous CI APK, create data, then install the new APK over it
- Area: data safety · Size: M · Scouts: ci-e2e
- Why: Migrations (schema 1 to 8) are unit-tested only. A broken migration or a changed storage key would wipe users' scripts on update.
- Evidence: `docs/plans/2026-12-09-night.md:47-48`; `promptly-stress.yml:117-122` (download pattern).
- Verify: download the newest non-expired `promptly-android-test-apk` from an earlier successful run, run 02's create steps, `adb install -r` the new APK, and assert the script is still there. Non-gating at first.
- Parallel: a new script or job. Uses the expiry filter from B57.

### B53. Android backup round-trip on the emulator (bmgr)
- Area: data / founder decision · Size: M · Scouts: ci-e2e
- Why: Backup is on and disclosed, but nothing checks that data survives backup and restore, or that excluded files stay excluded.
- Evidence: no backup step in `.github/scripts` or `promptly-ci.yml`.
- Verify: create a script, run `bmgr backupnow`, `pm clear`, `bmgr restore`, relaunch, and assert the item is back. Print the output. Non-gating.
- Parallel: a new script.

### B54. Recovery after the app is killed mid-recording (emulator)
- Area: recording · Size: M · Scouts: plans
- Why: Whether a partial file plays, and whether the recovered-takes notice appears, has never been exercised end to end.
- Evidence: `QUALITY_CHECKLIST.md:64`.
- Verify: Maestro starts recording, kills the app after N seconds and relaunches. It asserts the Home recovered-takes notice, and the host runs `ffprobe` on the recovered file. Camera flow, non-gating.
- Parallel: a new `.maestro` flow.

### B55. Emulator evidence that the prompter overlay is absent from the recorded file
- Area: recording (REC-02) · Size: M · Scouts: plans
- Why: This is a release blocker that has never been checked. The emulator's virtual camera can at least show whether prompter text leaks into the file.
- Evidence: `QUALITY_CHECKLIST.md:54`; `DEVELOPMENT_PLAN.md:62`.
- Verify: record with a high-contrast marker script. The host decodes frames with ffmpeg and asserts the marker is absent. Report it as emulator evidence only. The real-device check stays in F12.
- Parallel: a new flow plus a host Python script.

### B56. Backup import and .txt/.md import through the real Android document picker
- Area: data · Size: M · Scouts: plans
- Why: The share sheet, document picker and file hand-off have never run outside Jest.
- Evidence: `QUALITY_CHECKLIST.md:34,47-48`.
- Verify: `adb push` fixture files, then Maestro drives DocumentsUI to pick them. The imported scripts appear, and a second import of the same backup adds nothing.
- Parallel: a new flow plus fixtures.

### B57. Stress workflow: stop using the hard-coded APK run ID that expires on 2026-12-16
- Area: ci-robustness · Size: S · Scouts: ci-e2e, plans (SIGSEGV monitoring)
- Why: `STRESS_RUN_ID 48242486044` points to a 7-day artifact from 2026-12-09. The next stress run after the 16th fails at download. `ios-stress` does not filter out expired artifacts either. The stress runs are also how the GWP-ASan SIGSEGV fix is being watched.
- Evidence: checked `promptly-stress.yml:26,38`; `promptly-ci.yml:90` (retention 7 days); `promptly-ios-stress.yml:47`.
- Verify: default to `gh api …/artifacts?name=…` with `select(.expired==false)` in both workflows. A dispatch picks the newest valid run. Record the crash-line tally (expected 0) in `docs/plans`.
- Parallel: `promptly-stress.yml`, `promptly-ios-stress.yml`.

---

## Wave 4: CI speed and determinism, and test hardening

### B58. Cache the iOS build: Pods, SwiftPM and ccache
- Area: ci-perf · Size: M · Scouts: ci-e2e
- Why: Every run rebuilds from scratch, with about 2.5 min of pod install and about 43 min of xcodebuild.
- Evidence: `promptly-ci.yml:168-195` (no actions/cache).
- Verify: a second push with no native changes shows a clearly shorter build step, and the flows still pass.
- Parallel: `promptly-ci.yml` ios-build. Do it after B3.

### B59. Skip the dev-launcher taps in launch.yaml for release builds
- Area: ci-perf · Size: S · Scouts: ci-e2e
- Why: The release build has no dev launcher, yet each launch waits about 7.5 s on optional taps. That happens about 22 times per Android run.
- Evidence: `.maestro/shared/launch.yaml:31-44`; run 49151135913.
- Verify: guard the taps with `DEV_CLIENT == 'true'` and keep the ANR "Wait" tap. The "Flows Passed in" time drops. The README tells local dev users to pass `-e DEV_CLIENT=true`.
- Parallel: `.maestro/shared/launch.yaml`, `.maestro/README.md` (conflicts with B64).

### B60. Remove the duplicated Android smoke sleeps and the second cold-start measurement
- Area: ci-perf · Size: S · Scouts: ci-e2e
- Why: The smoke step sleeps 30 s, then 25 s, then measures cold start 3 times. `startup-android.sh` measures it again 5 times, so about 80 s per run is wasted.
- Evidence: checked `promptly-ci.yml:136-139`; `.github/scripts/startup-android.sh:6-17`.
- Verify: replace the sleeps with a wait on `sys.boot_completed` and `pidof`. The cold-start median line is still printed.
- Parallel: `.github/scripts/android-e2e.sh`. Do it after B43.

### B61. Retry the iOS dark and large-text tours once, as Android does
- Area: flaky · Size: S · Scouts: ci-e2e
- Why: Both tours failed at launch right after `simctl ui` changed the appearance in run 48443929958. Android retries once.
- Evidence: `promptly-ci.yml:252,258`; `.github/scripts/dark-android.sh:7-18`.
- Verify: the next run shows 7 screenshots for each tour.
- Parallel: `.github/scripts/ios-e2e.sh`. Do it after B44.

### B62. Fix the iOS flow 14 race with the "Open in app?" dialog, so it can leave ios-flaky
- Area: flaky · Size: M · Scouts: plans, ci-e2e
- Why: It fails about once in 11 runs. `open-link.yaml` taps "Open" by English text with an 8 s optional wait, which can expire before the dialog appears.
- Evidence: `.maestro/14-deep-links.yaml:5-15`; `.maestro/shared/open-link.yaml:91-104`; run 48443929958.
- Verify: open the URL with `xcrun simctl openurl` from the host, or wait for the dialog button's ID. Flow 14 passes 20 of 20 times in `promptly-ios-stress` before the tag is removed.
- Parallel: `.maestro/shared/open-link.yaml`, `14-deep-links.yaml`. Do it after B50.

### B63. Per-flow results table in the job summary, and warnings for missing screenshots
- Area: ci-reporting · Size: S · Scouts: ci-e2e (×2)
- Why: Android writes `e2e/report.xml`, but nothing reads it. iOS writes no JUnit at all. Non-gating tours can fail and produce no screenshots while the run stays green (run 48443929958).
- Evidence: `promptly-ci.yml:141,226,253,259,297`; `.github/scripts/ios-stress.sh:44-51`.
- Verify: the run page shows a Flow / Platform / Result / Gating table. `check-shots.sh` expects N files per folder and emits `::warning::`, checked against the artifacts of run 48443929958.
- Parallel: `.github/scripts/`. Do it after B43 and B44.

### B64. Every top-level flow has a CI path; complete flowsOrder; refresh the Maestro README
- Area: ci-checks / docs · Size: S · Scouts: ci-e2e (×2)
- Why: Non-core flows run only when named in shell lines, so a new or misspelled flow could silently never run. `flowsOrder` lists only 01-06, so the order differs between platforms, and flow 13 depends on state from earlier flows. The README still says "never executed" and its table stops at 07.
- Evidence: `src/__tests__/maestroTestIds.test.ts:63-80`; `.maestro/config.yaml:141-149`; `.maestro/README.md:8-23,120-124`.
- Verify: a Jest test fails when a flow is neither core nor named in CI, and passes today. Both platforms log the same order. The README table lists 01-19 with platform, gating status and CI step.
- Parallel: `src/__tests__/`, `.maestro/config.yaml`, `.maestro/README.md`.

### B65. Pin Xcode and the simulator model
- Area: ci-determinism · Size: S · Scouts: ci-e2e
- Why: `ls Xcode_* | sort -V | tail -1` can pick a beta Xcode. "First iPhone of the newest runtime" changes the device model and screenshot size when the runner image changes.
- Evidence: `promptly-ci.yml:160,213`; `promptly-ios-stress.yml:69-70`; `promptly-store-screenshots.yml:190`.
- Verify: select Xcode 26.x excluding betas, with a fallback, and the simulator by name. The log prints the same Xcode and device on consecutive runs.
- Parallel: the three workflow files (conflicts with B3, B20 and B58, so do it last of these).

### B66. Upload the native build logs when a build fails
- Area: artifact-checks · Size: S · Scouts: ci-e2e
- Why: Only the first 200-250 grep hits are printed. Swift or Kotlin errors beyond that are lost with the runner.
- Evidence: `promptly-ci.yml:82-84,189-195`.
- Verify: `upload-artifact` with `if: failure()` for `gradle.log` and `build.log`. Check it with a deliberate compile error on a scratch branch.
- Parallel: `promptly-ci.yml`.

### B67. Non-gating Android API 35 run (targetSdk is 36; CI tests only API 34)
- Area: platform coverage · Size: M · Scouts: ci-e2e
- Why: Edge-to-edge, insets and predictive back are enforced only on Android 15 and later.
- Evidence: `react-native/gradle/libs.versions.toml` (`targetSdk = "36"`); checked `promptly-ci.yml:124` (`api-level: 34`).
- Verify: a matrix entry for API 35 runs the core suite and the tour. Compare screenshots for header and status-bar overlap.
- Parallel: `promptly-ci.yml`.

### B68. Add e2e coverage for licenses, editor undo/redo/paste, the first-run checklist and the diagnostics deep link
- Area: coverage-gap · Size: M · Scouts: ci-e2e (×3), plans
- Why: These testIDs are referenced by no flow: `settings-licenses`, `license-text`, `editor-undo`, `editor-redo`, `editor-paste`, `editor-stats`, `first-run-checklist` and `first-run-hide`. Undo is a guard against data loss. The diagnostics deep link and Copy report have never run outside Node.
- Evidence: grep of `src` against `.maestro`; `QUALITY_CHECKLIST.md:71`.
- Verify: new or extended core flows pass on both platforms. Open the licenses screen and an item. Type, erase, undo and redo. Hide the checklist and check it stays hidden after a relaunch. Run `openLink promptly://settings/diagnostics`, tap Copy report, and paste the result.
- Parallel: `.maestro/` (01, 02 and new flows).

### B69. Record and take e2e: delete and retake, Voice Follow mode visibility, iOS without a camera
- Area: coverage-gap · Size: M · Scouts: ci-e2e (×3)
- Why: No flow uses `take-delete`, `take-retake` or `mode-voice`, and the free-take gate is only unit-tested. On iOS the record screen never runs in CI. The simulator has no camera, which makes it a good test of the camera-unavailable path.
- Evidence: `src/app/prepare/[id].tsx:83-99,215`; `src/app/record/[id].tsx:531-545`; `promptly-ci.yml:206`.
- Verify: on Android (camera, non-gating), record, retake, delete with a confirm, and check the count drops. If `mode-voice` is visible, select it and assert its state. Record whether the emulator and simulator expose it. On iOS, `prepare-start` shows `record-notice` or `record-camera-retry`, and `record-close` returns to prepare.
- Parallel: new `.maestro` flows.

### B70. Check flow 19's safe-zone band side automatically
- Area: artifact-checks · Size: S · Scouts: ci-e2e
- Why: Flow 19 exists to prove the wide band is on the physical right in both Hebrew and English, but nothing checks its screenshots.
- Evidence: `.maestro/19-safe-zone.yaml:1-5,45`; `.github/scripts/hebrew-android.sh:33-48`.
- Verify: a Python check compares the brightness of the right and left edge bands. It passes on the current artifacts and fails on a mirrored image.
- Parallel: `.github/scripts/`.

### B71. Tests for db.ts open retry and migration rollback or downgrade
- Area: tests/data-safety · Size: S · Scouts: code (×2)
- Why: `db.ts` has 38.9% line coverage, and its "retry after a failed open" behaviour is untested. In `migrate()`, the ROLLBACK path and the user_version > MIGRATIONS.length case are not pinned by tests.
- Evidence: `src/services/db.ts:29-48`; `src/storage/migrations.ts:62-78`.
- Verify: a mocked `openDatabaseAsync` rejects and then resolves, and the second call succeeds with one migrate. With `nodeSqlite.ts`, a broken migration leaves user_version and rows unchanged, and `user_version=99` opens without throwing. db.ts coverage goes above 90%.
- Parallel: `src/services/__tests__/`, `src/storage/__tests__/`.

### B72. Teleprompter tests: imperative handle, tap-to-jump, drag and reflow
- Area: tests · Size: M · Scouts: code
- Why: The core screen has 50.6% branch coverage. restart and nudgeLines, handleTap, the pan gesture and the remap after rotation or a font change are untested.
- Evidence: `src/features/teleprompter/Teleprompter.tsx` (uncovered 114-115, 238-283).
- Verify: extend `Teleprompter.render.test.tsx`. Branch coverage goes above 75%.
- Parallel: the teleprompter tests only. Coordinate with B80.

### B73. Coverage pack: nativeMedia wrapper, Settings remote and unlock, client AI error mapping
- Area: tests · Size: S · Scouts: code (×3)
- Why: nativeMedia has 65% function coverage: listener removal, `cancel()` and remote-key errors are untested. `settings/index.tsx` has 63% branch coverage. `ai.ts` retry and error-code mapping are untested (AI stays off, and fetch is mocked).
- Evidence: `src/services/nativeMedia.ts:36-41,58-80`; `src/app/settings/index.tsx:65-92`; `src/services/ai.ts:44,56,139`.
- Verify: mocked native module and mocked fetch for 401, 403, 429, 503, bad JSON and abort. No network access and no `AI_ENABLED` change. Function coverage goes above 85%.
- Parallel: test files only.

### B74. Server: blank env vars must fall back to the default, not become 0
- Area: server/correctness · Size: S · Scouts: code
- Why: `Number('')` is 0, so a var left blank in the dashboard turns limits such as `PRO_PER_MONTH` or `MAX_OUTPUT_TOKENS` into 0.
- Evidence: checked `server/src/index.ts:223-226` (`num`).
- Verify: a pure `configFromEnv(env)` module with Vitest cases for `''`, `' '`, `'-1'`, `'abc'` and `'7'`. `cd server && npm run typecheck && npm test`. No deploy.
- Parallel: `server/src/`. Conflicts with B76 on index.ts, so do it first.

### B75. Server: a timeout and an injectable fetcher for the RevenueCat call
- Area: server/correctness · Size: S · Scouts: code
- Why: The fetch has no timeout, so a hanging upstream holds the Worker request. Non-2xx responses and the 503 mapping are untested.
- Evidence: checked `server/src/entitlements.ts:53` (plain fetch); `handler.ts:183-187`.
- Verify: `AbortSignal.timeout(~5s)` and a fetcher parameter. Vitest covers a 500 that throws, a hang that aborts, and a 200 that parses. `/v1/balance` returns 503 when the call throws.
- Parallel: `server/src/entitlements.ts`, `handler.ts`.

### B76. Server: tests for the Durable Object Counters, and a coverage script
- Area: server/tests · Size: M · Scouts: code (×2)
- Why: No test imports `index.ts`, which holds the quota primitives, `eraseScope` (behind the 12-13 deletion route) and the day-pruning alarm (behind the retention claim). The server has no coverage tool.
- Evidence: `server/src/index.ts:70-183`; `server/package.json`.
- Verify: add `@cloudflare/vitest-pool-workers` or a fake DurableObjectState, plus `@vitest/coverage-v8` (free dev dependencies). Tests show reserve refused at the limit, `eraseScope` removing every key, and the alarm deleting older day keys. Add a `test:coverage` script. No deploy.
- Parallel: `server/`. Do it after B74.

### B77. Dead code and stale comments in the monetization code
- Area: cleanup · Size: S · Scouts: code (×2)
- Why: `ProBadge`, `hasRoomToRecord`, the `motion` token and unused Feature values are never referenced. The entitlements header still marks the 10-take limit as "PROVISIONAL" and describes AI and caption-style Pro perks.
- Evidence: `src/components/ProBadge.tsx`; `src/services/files.ts:89`; `src/theme/tokens.ts`; `entitlements.ts:6-12,97-99,102-108`.
- Verify: typecheck, lint and test pass, and grep finds no remaining references. Comments mark the free Voice Follow limit as decided on 2026-12-13 and keep the AI allowances marked provisional.
- Parallel: `entitlements.ts`, `files.ts` (do it after B17), components, tokens.

---

## Wave 5: product hardening (data, captions, a11y, docs, locales)

### B78. UNIQUE index on recordings.file_name, with a dedupe migration
- Area: data · Size: M · Scouts: plans
- Why: Orphan recovery re-reads the DB before registering a file, but a race can still register the same file twice.
- Evidence: `DEVELOPMENT_PLAN.md:145`; `src/features/recording/orphanRecovery.ts:106`.
- Verify: a migration that dedupes existing rows and adds the index. Upgrade tests from every shipped schema on real SQLite. A concurrent recovery test.
- Parallel: `src/storage/migrations.ts`, `orphanRecovery.ts`. Do it after B71.

### B79. A length and line cap for very long caption cues
- Area: captions · Size: S · Scouts: plans
- Why: Very long cues have no cap and overflow the preview and the SRT.
- Evidence: `DEVELOPMENT_PLAN.md:126`.
- Verify: unit and fast-check tests show no cue exceeds N characters or 2 lines after the split, and timing is preserved.
- Parallel: `src/features/captions/captions.ts` (conflicts with B80 and B88).

### B80. Fix the two caption and pace edge cases left after the bug hunt
- Area: captions / prompter · Size: M · Scouts: plans, docs
- Why: (a) Dedupe across mixed timed and estimated transcript parts compares only the last segment. (b) An aligner jump and the next advance batched into one render can count skipped words in the learned pace.
- Evidence: `docs/testing/bug-hunt-2026-12-10.md:34-36`.
- Verify: a failing test first for each, then the fix. Full Jest green.
- Parallel: `src/services/transcription.ts`, `src/app/record/[id].tsx` (do it after B14).

### B81. Split scripts without line breaks into render chunks for Voice Follow
- Area: performance · Size: M · Scouts: plans
- Why: A single-paragraph script renders as one Text block, so every recognized word re-measures the whole script.
- Evidence: `DEVELOPMENT_PLAN.md:114-115`.
- Verify: a render-count test with a 3000-word single paragraph, plus the existing character-to-scroll mapping tests.
- Parallel: `src/features/teleprompter/`. Do it after B72.

### B82. Android Voice Follow: warn when the recognizer fails mid-take (JS side)
- Area: recording · Size: M · Scouts: plans
- Why: After a recognizer "network" error, the rest of the take records video only, and the take silently counts as a success.
- Evidence: `DEVELOPMENT_PLAN.md:75-77`.
- Verify: `recordingSession.test.ts`: a Voice Follow error mid-take flags the take and notifies the user. It stays non-destructive (no auto-stop). Whether to stop or keep recording is still a device choice, part of F12.
- Parallel: `src/features/recording/`.

### B83. Keep the free Voice Follow counter across reinstall (iOS Keychain through expo-secure-store)
- Area: monetization · Size: M · Scouts: plans
- Why: The 10-take trial resets on reinstall. expo-secure-store is already a dependency (checked, `package.json:25`), so no new native dependency is needed.
- Evidence: `DEVELOPMENT_PLAN.md:94`; `entitlements.ts:104`.
- Verify: Jest with a mocked SecureStore: the counter is read back when SQLite is empty, and "Delete all my data" keeps it, as `privacy-policy-draft.md:15` already says. Document that the Android Keystore value does not survive uninstall. If any privacy text would need to change, stop and add it to the founder list.
- Parallel: `src/features/monetization/`, `useBootstrap.ts` (do it after B18).

### B84. Text-field outlines reach 3:1 contrast (WCAG 1.4.11)
- Area: accessibility · Size: S · Scouts: docs, product-ux
- Why: Field borders are about 1.2:1 against the background.
- Evidence: `docs/design/accessibility-audit.md:127-129`.
- Verify: an `inputBorder` token at 3:1 or more in light and dark, checked by `contrast.test.ts`. Render tests and CI screenshots.
- Parallel: `src/theme/`, the input components.

### B85. Record screen: a readable backing for the Voice Follow status and footnotes over the camera
- Area: accessibility · Size: S · Scouts: docs, product-ux
- Why: These texts sit directly on the live camera, so their contrast depends on the scene.
- Evidence: `accessibility-audit.md:129-131`; `record/[id].tsx:427-429,476-480,551-553`.
- Verify: a pill or scrim like the timer's, a render style test, emulator screenshots, and an update to the audit doc.
- Parallel: `src/app/record/[id].tsx`.

### B86. Large text (AX5 / 200%) checks in CI, including the paywall's fixed purchase area
- Area: accessibility · Size: M · Scouts: plans, docs
- Why: Audit check 7 (Prepare, the paywall footer, the record controls in landscape) has not been done. At large text sizes the paywall's fixed purchase area takes about half the screen.
- Evidence: `accessibility-audit.md:121`; `QUALITY_CHECKLIST.md:67`.
- Verify: Maestro runs with `font_scale 2.0` on Android and the largest content size on iOS. Clipping fixed with fontScale render tests. Screenshots reviewed.
- Parallel: `src/app/paywall.tsx` (do it after B33 and B35), tour scripts.

### B87. Extend the a11y audit to the Teleprompter and Voice Follow screens, and add a hierarchy check in CI
- Area: accessibility · Size: M · Scouts: launch-ops, ci-e2e
- Why: The audit left out the core-task screens. Nothing in CI flags tappable elements without a label.
- Evidence: `accessibility-audit.md:5-6`; `.github/scripts/print-e2e-diagnostics.sh:49-74`.
- Verify: code audit plus render tests for labels, roles and live regions. A script lists unlabeled clickables from the Maestro hierarchy on the main screens (non-gating at first). Findings go into the audit doc.
- Parallel: `docs/design/accessibility-audit.md`, `.github/scripts/`.

### B88. Draft the Accessibility Nutrition Label answers (iPhone and iPad) with evidence
- Area: store-readiness (draft only) · Size: M · Scouts: launch-ops
- Why: App Store Connect asks which accessibility features each device supports. No doc covers this.
- Evidence: no "nutrition" doc in `docs/`; `contrast.test.ts:30`; `Teleprompter.tsx:79`.
- Verify: `docs/launch/accessibility-labels.md` with a claim, evidence and how-verified for each feature. Anything without simulator or Maestro evidence is marked "do not claim". Entering the answers stays with the founder (F8).
- Parallel: a new doc. Do it after B86 and B87.

### B89. Landscape takes: save orientation and size, use 16:9 frames and landscape segmentation
- Area: recording / captions · Size: M · Scouts: product-ux (×3)
- Why: Every take is saved with width and height null. The take preview and captions editor use fixed 9:16 frames. `LANDSCAPE_SEGMENTATION` is never used by the app.
- Evidence: checked `finalizeTake.ts:165-166` (`width: null, height: null`); checked `LANDSCAPE_SEGMENTATION` is referenced only in tests; `take/[id].tsx:344-347`; `captions/[id].tsx:152,444`.
- Verify: a finalizeTake unit test stores the orientation. Render tests show the frame aspect ratio. The captions screen passes landscape segmentation for landscape takes. CI flow 03 with landscape checks the DB row.
- Parallel: `finalizeTake.ts`, `take/[id].tsx`, `captions/[id].tsx` (conflicts with B79 and B99).

### B90. Format dates in the app language
- Area: i18n · Size: S · Scouts: product-ux
- Why: Nine calls to `toLocale*` pass no locale, so dates can appear in a language different from the UI.
- Evidence: `src/app/index.tsx:206,212`; `takes.tsx:23`; `take/[id].tsx:310`; `scripts/index.tsx:59,91`.
- Verify: `formatDateTime(ms)` in `i18n.ts` with tests for he, ar and en. All 9 calls replaced.
- Parallel: `src/localization/i18n.ts` and the screens above. Do it after B12.

### B91. Launch docs refresh, part 2: architecture, product and research docs
- Area: docs · Size: M · Scouts: plans, docs (×6)
- Why: These docs are stale:
  - DEVELOPMENT_PLAN (last updated 2026-10-23);
  - PROJECT_SUMMARY (test counts that disagree, an import feature called "no UI", "7 conflicts");
  - PRD statuses;
  - the architecture overview, which is missing modules and the iOS audio strategy;
  - native-module-review, which lists fixed items as risks;
  - device-poc-runbook ("never compiled");
  - feature-parity and competitor-scan, which miss the shipped SRT export and file import.
- Evidence: `DEVELOPMENT_PLAN.md:3,6-17,55-67,143-144`; `docs/PROJECT_SUMMARY.md:12-20,123,169-184,264-304`; `docs/product/prd.md:19,28,33`; `docs/architecture/overview.md`; `docs/architecture/native-module-review.md:77,105,107`; `docs/testing/device-poc-runbook.md:21`; `docs/research/2026-12-08-feature-parity.md:66-67`.
- Verify: there is one current test count that matches `npx jest` and server Vitest output. Every status cites a file:line or a QUALITY_CHECKLIST row. No item is listed as open when the 12-13 report marks it decided.
- Parallel: the docs above. Do it after B37.

### B92. Business and marketing docs: describe the launch build (burn-in, caption styles and AI off)
- Area: docs/business · Size: S · Scouts: docs (×5)
- Why: The following docs overstate what Pro gives in the launch build:
  - `pricing-model.md` lists caption styles and AI under Pro;
  - the paywall variants use a benefit that has been removed;
  - `revenue-levers` claims "code reads introPrice" (grep finds none), and levers 3 and 4 are not marked done;
  - the launch kit and video scripts #11 and #23 promote burn-in.
- Evidence: `docs/business/pricing-model.md:14-17`; `paywall-variants-2026-12-09.md:8-38`; `revenue-levers-2026-12-07.md:8-12,28-30`; `docs/marketing/launch-kit.md:33`; `video-scripts-30-2026-12-08.md:114-118,202`.
- Verify: a "Launch build 1.0" column or note, where every ✓ traces to an active gate. Videos #11 and #23 are tagged "burn-in build only". The intro-offer claim is corrected. storeClaims (B28) runs over the docs if they are in scope.
- Parallel: `docs/business/`, `docs/marketing/`.

### B93. Store metadata files for es, pt-BR, fr, de and ar
- Area: store-copy · Size: L · Scouts: docs, launch-ops
- Why: The app ships 7 languages, but only en-US and he have paste-ready files covered by the limit tests. The localized draft also wrongly says the templates and sample are English-only.
- Evidence: `store/metadata/{en-US,he}`, `store/play/{en-US,he-IL}`; `scripts/__tests__/storeMetadata.test.js:43`; `docs/launch/store-listing-localized-draft.md:12` vs `src/features/scripts/templateLocales/`.
- Verify: folders per locale with name, subtitle, keywords, promo and description. `storeMetadata.test.js` limits pass, and the extended storeClaims shows 0 conflicts. Each file is marked as a machine translation awaiting native review (F15).
- Parallel: `store/`, `storeMetadata.test.js`. Do it after B28 to B30.

### B94. "What's New" and release-notes templates per locale
- Area: store metadata · Size: S · Scouts: launch-ops
- Why: Play needs notes on every release, and the App Store needs them from 1.0.1 onward. The hotfix path has no release-notes step.
- Evidence: no release notes under `store/`; `release-day-runbook.md:53-61`.
- Verify: templates of 500 characters or fewer, length and no-AI tests, and a runbook step.
- Parallel: `store/`, the runbook (do it after B38).

### B95. Note Play's Hebrew locale code (iw-IL)
- Area: store metadata · Size: S · Scouts: launch-ops
- Why: Play tools use `iw-IL`, but the folder is `he-IL`.
- Evidence: `store/play/he-IL/`; `storeMetadata.test.js:43`.
- Verify: confirm the code on Google's public supported-languages page. Add a README line, or rename the folder and update the test.
- Parallel: `store/README.md`.

### B96. Extend the simulated Voice Follow benchmark to es, pt, fr, de and ar
- Area: voice-follow · Size: M · Scouts: docs
- Why: Only EN and HE are covered, so aligner regressions in the other 5 languages would go unnoticed.
- Evidence: `docs/testing/voice-follow-benchmark.md:3,104`.
- Verify: sentence banks and confusion sets per language. Thresholds set from the measured values. A table from `VF_BENCH_PRINT=1` added to the doc.
- Parallel: `src/features/voice-follow/benchmark/`.

### B97. Funnel spec and enum-only funnel events (the provider stays off)
- Area: analytics · Size: M · Scouts: launch-ops (×2)
- Why: No doc maps the funnel steps to events. There are no events for permission results, consumption of the Voice Follow trial or its gate, paywall closed without purchase, or export destination.
- Evidence: `src/services/analytics.ts:26-45`; `docs/business/revenue-levers-2026-12-07.md:14-15`.
- Verify: `docs/business/funnel-events.md`. Enum-only events, each emitted once per action and carrying no free text (tests). A grep-based test fails if a funnel event is missing from `src`. No provider is configured.
- Parallel: `src/services/analytics.ts`, the screens' track calls (do it after B32 and B33).

### B98. Small UX fixes in Library and editor
- Area: library / editor · Size: S · Scouts: product-ux (×5)
- Why: Several small gaps:
  - the library + button skips `script_created` and the first-run step;
  - Paste with an empty clipboard gives no feedback;
  - the empty library has no body text and no action;
  - there is no search clear button on Android;
  - duplicate folder names are allowed.
- Evidence: `scripts/index.tsx:285,297-301,320`; `scripts/[id].tsx:232-234`; `repositories.ts:303-310`.
- Verify: Jest for each: source `library`, the `create.clipboardEmpty` announcement, the empty-state button, `library-search-clear`, and a case-insensitive duplicate name rejected with an inline message. Strings in 7 locales.
- Parallel: `scripts/index.tsx` (do it after B12), `scripts/[id].tsx` (do it after B13), `repositories.ts`.

### B99. Small UX fixes in Settings, record and captions
- Area: settings / record / captions · Size: S · Scouts: product-ux (×5)
- Why: Several small gaps:
  - Reset teleprompter has no confirmation and no feedback;
  - the permission screen does not say which permission is missing;
  - speed changes made during a take are lost;
  - Regenerate discards hand edits without asking;
  - the captions screen shows a dead "Generate" button before the take loads.
- Evidence: `settings/index.tsx:119`; `record/[id].tsx:69,384-407,563-567`; `captions/[id].tsx:61,84,115,152,368`.
- Verify: Jest: a confirm alert and an announcement on reset; a mic-only body text when the camera is granted; `setPrompter({wpm})` on stop; a confirm when dirty; DelayedLoading while pending.
- Parallel: `settings/index.tsx`, `record/[id].tsx` (do it after B14 and B85), `captions/[id].tsx` (do it after B89).

### B100. Don't leave empty "Untitled" scripts behind
- Area: editor · Size: S · Scouts: product-ux
- Why: Create › Blank, then Back, leaves an empty row in the library.
- Evidence: `src/app/create.tsx:386`; `scripts/index.tsx:297-301`.
- Verify: an editor unmount test: an untouched empty script is soft-deleted (restorable, `scripts.remove`), and a script with any text is never removed. Extend flow 02.
- Parallel: `scripts/[id].tsx`. Do it after B13 and B98.

---

## Wave 6: lower priority, burn-in-only checks, small feature additions, refactors

### B101. Store screenshots: reuse the CI simulator app instead of rebuilding
- Area: ci-perf · Size: M · Scouts: ci-e2e
- Why: Each run spends about 45 min on a duplicate macOS build.
- Evidence: `promptly-store-screenshots.yml:186-208`; `promptly-ios-stress.yml:39-56`.
- Verify: capture starts within minutes and the PNGs match those from the rebuilt app.
- Parallel: `promptly-store-screenshots.yml`. Do it after B20 to B23.

### B102. A shared, checksum-verified, cached setup-maestro action
- Area: ci-security / perf · Size: S · Scouts: ci-e2e
- Why: Four jobs run `curl | bash`, and each install takes 35-45 s.
- Evidence: `promptly-ci.yml:113-116,209-212`; the stress and store workflows.
- Verify: `.github/actions/setup-maestro` downloads the 2.13.0 zip, checks its sha256 and caches it. `maestro --version` prints 2.13.0.
- Parallel: all workflows (do it last).

### B103. Report the APK size, with a per-ABI budget
- Area: artifact-checks · Size: S · Scouts: ci-e2e
- Why: The JS bundle has a budget but the APK does not. Night-plan item 12 asks for this.
- Evidence: `promptly-ci.yml:41-43,85-90`.
- Verify: sizes in the summary, and the job fails above budget plus 10%.
- Parallel: `promptly-ci.yml` android job.

### B104. Measure iOS cold start
- Area: platform parity · Size: S · Scouts: ci-e2e
- Why: Startup regressions are tracked on Android only.
- Evidence: `.github/scripts/startup-android.sh`; `promptly-ci.yml:217`.
- Verify: `startup-ios.sh` prints the median of 5 launches (report only).
- Parallel: `.github/scripts/ios-e2e.sh`.

### B105. Re-run once when macOS runner capacity drops the iOS job
- Area: ci-robustness · Size: S · Scouts: ci-e2e
- Why: Run 48584434097 had no iOS result only because no runner was acquired.
- Evidence: the check-run annotation of that run.
- Verify: a `workflow_run` workflow with `actions: write` reruns failed jobs at most once, only when that annotation matches.
- Parallel: a new workflow file.

### B106. Run the screen tour on an Android tablet emulator
- Area: platform coverage · Size: M · Scouts: ci-e2e
- Why: Large-screen layout is checked only on iPad, but Play lists the app on tablets.
- Evidence: `promptly-ci.yml:127` (pixel_6 only).
- Verify: a non-gating `pixel_tablet` run of 08-tour, with screenshots reviewed.
- Parallel: `promptly-ci.yml`.

### B107. Dark-mode screenshots of the record and take screens on Android
- Area: ui · Size: M · Scouts: plans
- Why: The dark-mode tour skipped the camera screens.
- Evidence: `QUALITY_CHECKLIST.md:66`.
- Verify: flow 08 extended on Android (virtual camera), with screenshots reviewed.
- Parallel: `.maestro/08-tour.yaml`.

### B108. App icon on a home screen (CI launcher screenshots)
- Area: store-assets · Size: S · Scouts: plans
- Why: The icon has never been reviewed on a home screen.
- Evidence: `QUALITY_CHECKLIST.md:83`.
- Verify: adb and simctl home-screen screenshots in light and dark, reviewed.
- Parallel: a script only.

### B109. Find the cause of the intermittent iOS "tap accepted, screen unchanged" failures (flows 01, 02, 10, 12)
- Area: ci-e2e · Size: L · Scouts: plans
- Why: Single failures remain unexplained.
- Evidence: `QUALITY_CHECKLIST.md:32`.
- Verify: repeated `promptly-ios-stress` runs with debug output, then a fix or a documented cause with evidence.
- Parallel: read-heavy, plus `.maestro/shared/`.

### B110. Store screenshots for es, pt, fr, de and ar
- Area: store-assets · Size: L · Scouts: launch-ops
- Why: The localized listings would otherwise show English images.
- Evidence: `manifest*.json` (en and he only); `frame.py:53` (RTL includes ar).
- Verify: 5 framed PNGs per locale, headlines of 30 characters or fewer, marked as awaiting native review.
- Parallel: manifests and the store workflow. Do it after B93 and B101.

### B111. Open Graph and Twitter card meta on the landing and support pages
- Area: site · Size: S · Scouts: launch-ops
- Why: Launch posts would link to pages with no preview card.
- Evidence: `apps/promptly/index.html:4-14` (no `og:` tags).
- Verify: the tags on the EN and HE pages, with a 1200×630 image in the feature-graphic style. A local HTML parse test.
- Parallel: `apps/promptly/`.

### B112. Check the App Attest entitlement after prebuild in CI (AI readiness)
- Area: ai-readiness · Size: S · Scouts: docs
- Why: It is unverified whether the `appattest-environment` entitlement ends up in the app. This only matters once AI is turned on.
- Evidence: `docs/architecture/ai-proxy.md:97-101`.
- Verify: a CI step greps the prebuilt entitlements file (in the runner) and records the result in `ai-proxy.md`. If it is missing, the founder must enable the App ID capability (F2).
- Parallel: an iOS CI step.

### B113. Small feature additions: takes and export
- Area: takes / export · Size: M · Scouts: product-ux (×6)
- Why: Several small additions:
  - script titles on take rows;
  - the editor lists its own takes;
  - a "saved to Photos" badge;
  - a readable SRT file name;
  - copy the caption text for a post description;
  - a takes storage and cleanup view, with user-initiated deletes only.
- Evidence: `takes.tsx:23-40`; `index.tsx:206-219`; `repositories.ts:371,473-485`; `export/[id].tsx:199-202,242-263,248`.
- Verify: repository tests (a LEFT JOIN for the title, a `scriptId` filter), RTL tests, Maestro flow 13. Each addition gets its own commit and can be dropped if the founder wants a scope freeze.
- Parallel: `takes.tsx`, `export/[id].tsx`, `repositories.ts`, `scripts/[id].tsx`.

### B114. Small feature additions: record and prepare
- Area: record / prepare · Size: M · Scouts: product-ux (×3)
- Why: Three small additions:
  - remaining time or progress through the script during a take;
  - A-/A+ text size buttons on the record screen before a take;
  - remember the last mic-check result for each input.
- Evidence: `record/[id].tsx:468-475,559-604`; `prepare/[id].tsx:52,240,254,343`.
- Verify: a pure remaining-time helper with tests, RTL tests, and a kv round-trip for the mic check.
- Parallel: `record/[id].tsx` (do it after B99), `prepare/[id].tsx`.

### B115. Captions editor tools
- Area: captions · Size: L · Scouts: product-ux (×5)
- Why: Several editing tools are missing:
  - per-cue start and end nudge (`retimeCue` exists but is unused);
  - a readout of the total shift;
  - undo;
  - find and replace;
  - split at the cursor.
- Evidence: `captions.ts:182,387`; `captions/[id].tsx:204-207,363-367,414-426`.
- Verify: pure helpers with unit tests (overlaps fixed, RTL safe), RTL tests, a11y labels, flow 04.
- Parallel: `captions/[id].tsx` (do it after B99), `captions.ts` (do it after B79).

### B116. Template preview before a script is created
- Area: templates · Size: M · Scouts: product-ux
- Why: Tapping a card creates a script immediately.
- Evidence: `templates.tsx:96-113`.
- Verify: a sheet with the body and a "Use template" button. `script_created` fires only on Use. Flow 17 updated.
- Parallel: `templates.tsx`.

### B117. Native media fixes that can be verified on the emulator or simulator (Wave 6 because a phone must confirm them before release)
- Area: native-media · Size: L · Scouts: plans (×4)
- Why: Four fixes:
  - iOS mux re-encodes the video, which is slow and loses quality; use passthrough;
  - Android audio extraction ignores the AAC start offset, shifting captions by 20-50 ms;
  - Cancel does not stop the native decode;
  - on Android, Enter or Space can press a focused button after keyboard or remote use.
- Evidence: `DEVELOPMENT_PLAN.md:124-127,141-142`.
- Verify: changes only under `modules/promptly-media/` (not `ios/` or `android/`) and JS. A CI build plus media self-test flow 16 for duration, kept audio and beep timing. An emulator beep-onset measurement. Logcat timing for cancel. An adb keyevent flow for the focus issue. Report as Not tested on a device.
- Parallel: `modules/promptly-media/`, `.maestro/16-media-selftest.yaml`.

### B118. Verification for burn-in only (burn-in is OFF in production)
- Area: captions / native-media · Size: M · Scouts: plans (×4)
- Why: Four items that matter only when burn-in comes back:
  - the RLM rendering of mixed Hebrew and English has never been checked;
  - word-highlight burn-in has never run;
  - the burn-in crash in the iOS Simulator is unexplained;
  - iOS inserts every track with the file's length instead of its own.
- Evidence: `DEVELOPMENT_PLAN.md:94,125`; `QUALITY_CHECKLIST.md:34,59`.
- Verify: add mixed and highlight cases to the Android media self-test, with frame decode checks. A research note on the simulator crash citing public Apple sources. Compile-only for the iOS track fix, labelled as such.
- Parallel: `modules/promptly-media/`, `src/services/mediaSelfTest.ts`.

### B119. Behaviour-preserving refactors (after launch)
- Area: refactor · Size: L · Scouts: code (×4)
- Why: Several components are too large to review and test well:
  - the 441-line editor (extract `useScriptAutosave`);
  - the 575-line RecordScreen;
  - Diagnostics, Captions, Export, Prepare and Take screens, each over 300 lines;
  - the server's 171-line `handle()`.
- Evidence: `scripts/[id].tsx:53`; `record/[id].tsx:53,255`; `server/src/handler.ts:162-333`.
- Verify: one screen per commit. Existing tests and CI flows stay green, and coverage per file does not drop.
- Parallel: conflicts with almost every screen item, so run it alone and last.

### B120. Research note: segmented recording for crash safety
- Area: research · Size: S · Scouts: plans
- Why: A P1 candidate awaiting evaluation. Implementing it would be a founder-prioritized scope change (F19).
- Evidence: `DEVELOPMENT_PLAN.md:159`.
- Verify: a doc in `docs/architecture/` citing public VisionCamera docs and issues, with risks and effort.
- Parallel: a doc only.

### B121. Compare the generated Android manifest after prebuild with the backup disclosure (read-only)
- Area: privacy consistency · Size: S · Scouts: derived from ci-e2e (B53) and docs (data-safety)
- Why: Backup is on and disclosed. The Data safety answers depend on `allowBackup` and the backup rules in the generated manifest. Today nothing reads them.
- Evidence: `docs/launch/data-safety-android.md:33-38`; `app.json`; no manifest check in CI.
- Verify: a CI step after `expo prebuild --platform android` (in the runner, not committed) prints `allowBackup` and `fullBackupContent`/`dataExtractionRules`, and a Jest test compares them with app.json. Results are recorded in `data-safety-android.md`.
- Parallel: an Android CI step.

### B122. Remove the stale "native review pending" status from store files that a reviewer has signed off (bookkeeping)
- Area: docs · Size: S · Scouts: plans
- Why: Once F15 returns, translated files must be marked as reviewed per language, or the machine-translation warning stays forever. This is the autonomous follow-up to F15.
- Evidence: `QUALITY_CHECKLIST.md:34,36,69`.
- Verify: when a reviewer sign-off exists, remove the per-language flag in `store/README.md` and the checklist. Skip this item while no sign-off exists.
- Parallel: `store/README.md`, `QUALITY_CHECKLIST.md`.

---

## Founder-blocked

Each entry says exactly what unblocks it. Where code can be prepared on an unmerged branch with tests, the entry says so. Merging that branch is still the founder's call.

| ID | Item | Unblocked by | Raw items merged |
|---|---|---|---|
| F1 | Final app name, bundle ID and package. Replace "Promptly" in store files, the feature graphic and screenshot taglines (`scripts/rename.js`). Server `IOS_BUNDLE_ID`/`ANDROID_PACKAGE` (`server/wrangler.toml`). Store badges and the Smart App Banner on the site. | The founder picks the final name and bundle ID. After that, rename, re-render and CI are autonomous. | plans, docs, code, launch-ops (×3) |
| F2 | Production credentials: the 5 GitHub secrets (EXPO_TOKEN, ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, APPLE_TEAM_ID), `APPLE_TEAM_ID`/`ANDROID_CERT_SHA256` for integrity, the App ID capabilities, then the TestFlight and Play internal workflow runs. | The founder adds the secrets and approves each upload run. `node scripts/ascCheck.js` then reports all ok. | plans, docs, code |
| F3 | RevenueCat project, store products and final prices. Lifetime attached to the `pro` entitlement. A sandbox purchase, restore and refund matrix (PUR-\*). A check that a purchase survives an app update. Trial or intro-offer paywall terms, only if a trial is configured. | The founder sets the prices and store products and runs the sandbox matrix on a phone. If a trial is configured, the intro-offer UI becomes autonomous work. | plans, product-ux, docs (introPrice) |
| F4 | What Pro contains in v1: only unlimited Voice Follow, or also burn-in (which contradicts "burn-in OFF in production"). | A founder answer recorded in `DECISIONS.md`. | plans, docs |
| F5 | The paywall on devices without Voice Follow sells nothing (a 3.1.1/3.1.2 risk). The proposal is to hide "View Pro plans" there. | Founder decision 2 in `report-2026-12-13-he.md`. After that, the change is S and autonomous (render tests with Voice Follow unsupported, plus a Maestro check). It can be prepared on a branch now. | plans, code, docs, launch-ops |
| F6 | What uses up a free Voice Follow take: counted when Voice Follow starts (abuse-proof, as coded at `record/[id].tsx:129-134`) or when a take is saved (matches the "first 10 takes" copy). | A founder choice. After that, moving the increment and updating the tests and copy is autonomous. | code |
| F7 | Whether "everything else free" covers premium caption styles and word highlight when burn-in returns (`entitlements.ts:119-131` still gates them). | A founder pricing and scope decision. After that, FREE_FEATURES, the tests and `pricing-model.md` are autonomous. | code |
| F8 | Entering the store console forms: App Privacy, Data safety, Accessibility Nutrition Labels (draft B88), age rating, export compliance, review contact. Then submission. | The founder's store accounts, legal representation and the decision to submit. All drafts are ready. | plans, launch-ops |
| F9 | A crash reporter (Sentry type) and an analytics provider (the privacy draft says "[provider TBD]"). | Founder approval of a new processor, an account and possible spend. After that: wire it through `analyticsTransport`, update the privacy manifest and labels in one change, and pass B27. | plans, docs (×2), launch-ops |
| F10 | AI enablement: the deletion-resets-quota loophole (policy plus privacy text), INTEGRITY_MODE enforce, the paid prompt-quality eval (up to $1.46) and the Opus vs Haiku model choice. | The founder decides to turn AI on and approves the spend, credentials and the privacy text change. | plans, code, docs |
| F11 | Copy decisions: the absolute "Never lose your place" headline, and "Photos" vs "Gallery" on Android. | A founder call on marketing-adjacent wording. A per-platform "Gallery" string can be prepared on a branch. | plans |
| F12 | Real-phone test pass, covering: REC-02 overlay absent on device; A/V sync clap test; Voice Follow latency and accuracy (VF-04/05); HDR or 10-bit input, Media3 gap at start, iOS caption layer width, stroke parity and front-camera mirroring; long-take captions and recognizer restart (CAP-05/06); iOS separate-audio Voice Follow fallback (VF-01/01b); Bluetooth remote and iOS key repeat (RC-01); VoiceOver and TalkBack; camera, captions and export on a physical iPhone; caption position in an exported burn-in video; wording of the Bluetooth hint against measured accuracy; the Android stop-or-keep choice after a recognizer error (B82 follow-up). | The founder runs `docs/testing/founder-checklist-he.md` and `iphone-first-test-he.md` on real phones. A signed iPhone build needs F2. | plans (×6), ci-e2e, product-ux (×3) |
| F13 | Android `extractWav` assumes 16-bit PCM, so a float decoder gives garbage captions. | A real phone with a float-PCM decoder to validate. The conversion helper and its unit test can be prepared, but the change only ships after a device check. | docs |
| F14 | Expo SDK 58 patch update to clear 7 audit findings (10 advisories, 1 critical, build tools only). | Deliberately deferred until after the first real-phone test. The founder sequences it, then runs the full CI and repeats the device smoke test. | docs |
| F15 | Native-speaker review of es, pt-BR, fr, de, ar and the Hebrew copy, store drafts and a11y strings. | Native reviewers (spend) and a phone with a screen reader. B122 records sign-offs afterwards. | plans, docs |
| F16 | Real-device store captures (shots 1, 2, 5, 6, 7) and the 25-28 s preview video. | A real phone and a person on camera. After that, `frame.py --input` and storeClaims are autonomous. | launch-ops |
| F17 | Hebrew and other-locale privacy policy and terms pages. | Founder or legal approval of the translated legal text. A machine-translated draft can be prepared but not published. | launch-ops |
| F18 | OTA updates (expo-updates and an EAS Update plan). | Founder approval of a new native dependency and possible spend. | docs |
| F19 | Scope additions: "Take mode" (line-by-line recording with stitching), competitor-scan deferrals (auto-start captions after a take, .docx import), implementing segmented recording (B120 is the research only). | Founder prioritization. Auto-start captions also needs F12 to show the mic is released in time. | plans (×2), docs, product-ux |
| F20 | Italian UI and listing (research REQ-LG-1 named IT as a launch language). | A founder decision on whether a new launch language is in v1 scope. After that it is L and autonomous, with machine translation pending native review. | docs |
| F21 | AI rewrite tools (improve, conversational, tone, platform) accept a 12,000-character script, but every reply gets max_tokens 4000 and a 40 s timeout, so a long rewrite (Hebrew most of all) is cut or times out, and under the round-2 rule the user is still charged (bug hunt round 7, server-1). Options: (a) size max_tokens and the reservation from the input and raise the cap (more API spend per long request); (b) lower the rewrite input limit, or refuse before charging when the estimated reply cannot fit (a product limit); (c) refund cut-off rewrites (changes the round-2 charge rule). | A founder choice, since (a) is spend and (b)/(c) are product or pricing rules. AI is off (F10), so no user is affected today. After the choice the change is S-M and autonomous (server tests for budget, reservation and timeout). | review |
| F22 | Privacy wording after App Attest renewal (bug hunt round 8): `docs/launch/privacy-policy-draft.md`, `data-safety-android.md`, `app-privacy-ios.md` and `privacy-consistency-2026-12-10.md` say App Attest keys are 'kept for 400 days'; the server now renews an active key, so the accurate text is 'up to 400 days after last use'. | Founder or legal approval of the changed legal and store text (a legal representation). The edit itself is a few lines. | review |
| F23 | AI allowance wording vs counting (bug hunt round 12): free and subscription use one monthly counter per user (`m:<month>`; server handler.ts quotaFor, pinned by handler.test.ts), so a user who used free requests and then subscribes gets 150 minus those in that first month, while paywall benefit3 says 150 every month. | Founder choice (pricing copy): give the subscription its own monthly key so the first month is a full 150, or change benefit3 to say the allowance includes free use that month. AI is off (F10), so no user is affected today. Either change is S and autonomous after the choice. | review |
| F24 | AI Studio Shorten and time budget (bug hunt round 12): Shorten always sends the Length picker's 60 s default, so the server's 'about 60% of the original' fallback never runs and a short script is asked for a longer target; and in the worst case (RevenueCat 5 s + Play Integrity 2x5 s + model 40 s) the server can finish after the app's 45 s timeout, so a charged draft is shown as 'took too long'. | Product choice: add an 'Auto' length (no target) as Shorten's default, or have the server ignore a target at or above the input length; and one per-request deadline (fold into F21's budget and timeout decision). AI is off (F10). | review |

---

## Dropped or merged-away raw items

- **Already done:**
  - "Produce Hebrew Play phone screenshots": `hebrew-android.sh:39` already calls `play-store-android.sh he`. Only the framing is left, which is B24.
  - "No Android/Play screenshot pipeline": the raw capture exists, and the framing is B24.
  - "Verify iPad job completes after timeout raise": folded into B21 and B22.
- **Low value as stated:**
  - "Fail the build when the support e-mail is empty": `config.ts:36` already falls back to the founder's address, so this was reduced to one assertion in B4's guard test.
  - "Dormant intro-offer UI": no trial is planned, so it moved under F3 and the doc error is fixed in B92.
- **Duplicates:** the 278 raw items merged into the 142 entries above. The scouts behind each merge are listed in the item.
