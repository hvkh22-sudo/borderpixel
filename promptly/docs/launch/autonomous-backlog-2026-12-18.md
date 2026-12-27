# Autonomous list for the night of 2026-12-17 to 12-18

The founder asked for everything that can be done without them, to start at 04:00 Israel time (scheduled task `trig_01S7DSAynhfNRiCNRaR38MnZ`). This list was built by a 5-agent sweep: the 2026-12-13 backlog in two halves, the checklists, and CI and e2e evidence, followed by an adversarial critic that deduplicated it, checked every item against the Status table and the approval boundaries, and ordered it.

Rules: the same as `autonomous-backlog-2026-12-13.md` (no spend, no store or release workflows, `AI_ENABLED` stays false, no Worker deploy, no edits under `ios/` or `android/`, evidence from emulator or simulator only, and no blanket timeout increases or retries that hide a failure). Record evidence in that file's Status table.

Batching (critic's advice): an iOS cycle takes about 85 min and an Android cycle about 50–60 min. Put the `ios-e2e.sh` changes in one commit and the `promptly-ci.yml` gate changes in another. Docs need no CI wait.

## A. Can finish tonight (with CI evidence)

### N1 (B51/B53-B56 promote): Make the android-e2e-extra checks gating: B51 (both), B53, B54, B55, B56
- Size: S
- Remaining: Have android-e2e-extra.sh write gate files and exit non-zero when a promoted check prints FAIL or prints no result line. Keep B107, B108 and B87 report-only. Replace the job-level continue-on-error (promptly-ci.yml:202) with an explicit gate step, so a setup failure is still visible. The checks stay in their own job, because android-e2e has no spare time. Add a Jest test that fails against the old always-exit-0 script. Fix the 'NEW, NON-GATING ... has not run on CI' header (android-e2e-extra.sh:2-5), promptly-ci.yml:192/196 and the tally heading. B55 stays emulator-only evidence, and F12 stays open. Merged from B51-B56-promote and N1.
- Verify: Jest test with a faked results.txt holding a FAIL line or a missing line: the script exits non-zero. The next promptly-ci android-e2e-extra job is green and shows the gate table (one Android cycle of about 50-60 min).
- Evidence: .github/scripts/android-e2e-extra.sh:2-5, :275 (exit 0); promptly-ci.yml:201-202; e2e-gating-tally.md:43-46 (rule: promote after 5 consecutive passes). The sweep read 10 to 14 consecutive PASS job logs (job 152758190164 through 153349778564, runs 49600704394 to 49773486685).

### N10/B121-followup: Make the two B121 backup-manifest checks gating and record their first CI result
- Size: S
- Remaining: Remove continue-on-error at promptly-ci.yml:86 and :123, as the step comment asks ('until its first CI record ... remove it then'). Replace 'CI result: pending' in data-safety-android.md:47 with run 49773486685 / android job 153337946995 (allowBackup=true, no fullBackupContent, no dataExtractionRules). Add a status row. Pin the change in a workflow Jest test.
- Verify: Jest pin. The next promptly-ci android job is green with both steps no longer continue-on-error.
- Evidence: promptly-ci.yml:82-86, :121-123; docs/launch/data-safety-android.md:41-49 ('CI result: pending the first run of that step; record the run ID here'). B121 is already Done in the Status table (row 52); this is its own stated follow-up.

### C9-PERMS: CI lists the merged release manifest's permissions and flags AD_ID or anything unexpected
- Size: S
- Remaining: Extend scripts/androidBackupManifest.js, or add a sibling script run on the merged release manifest the android job already has. It prints every <uses-permission> with its maxSdkVersion, compares them with an expected set (CAMERA, RECORD_AUDIO, INTERNET, the storage permissions with maxSdk 32, and so on), and fails or warns on AD_ID, READ_MEDIA_* or FOREGROUND_SERVICE_*. Add a Jest fixture test. Record the real list and the run ID in data-safety-android.md section 4 and in store-compliance C9. If AD_ID is present, report it; do not remove it, because the Advertising ID answer belongs to F8.
- Verify: Jest test over a fixture manifest. The android job log prints the permission list. The doc rows cite the job ID.
- Evidence: store-compliance-checklist.md:62 (C9 'DONE / VERIFY'); data-safety-android.md:88-90 ('To verify ... AD_ID'; 'Confirm that RevenueCat 10.15 ... does not merge AD_ID'); promptly-ci.yml:120-127 (the merged manifest is already read). Nothing in .github checks AD_ID today.

### N2 (B67 promote): Make the API 35 core suite and the header/status-bar check gating (android-e2e-wide api35)
- Size: S
- Remaining: The api35 matrix variant fails when 'core suite on API 35' or 'header below the status bar (API 35)' fails. Tours and the tablet variant stay screenshot-only. continue-on-error at promptly-ci.yml:255 becomes per-variant, for example `continue-on-error: ${{ matrix.variant != 'api35' }}`, or the gate moves to an explicit step. Fix the stale 'never ran' headers in android-e2e-wide.sh:2-3 and promptly-ci.yml:244.
- Verify: Jest pin that api35 is not continue-on-error. The next CI api35 job is green with a gate line.
- Evidence: promptly-ci.yml:254-255; android-e2e-wide.sh:12 (promote after 5 passes). The sweep read 10 of 10 api35 logs with PASS (153349778573 latest).

### IOS-GATES (N3+N4): iOS: gate Hebrew 07 (one retry kept, as on Android) and the media self-test report, plus the host check when ffmpeg is present
- Size: S
- Remaining: In ios-e2e.sh:174-179, print 'Hebrew 07 on iOS: PASS', write the gate file and add it to GATES. A pass on the retry prints ::warning::, as in hebrew-android.sh. In selftest-ios.sh:6-8, gate 'media self-test (ios)'. Gate the host check only when ffmpeg exists; a missing ffmpeg gives a warning and the result DID NOT RUN. Move both rows from the tally's 'Not promoted' list. Update iosE2eScripts.test.js. Do this in one commit together with N7, or just before it, because each ios-e2e run takes about 85 min.
- Verify: The Jest test fails without the gates. The next ios-e2e run shows hebrew-07 and selftest PASS in the promoted-groups table (one iOS cycle; it needs a macOS runner).
- Evidence: e2e-gating-tally.md:34-35 (the 'Not promoted' rows cite only old failures: 47578153584 and runs before 48217145290); ios-e2e.sh:179 ('Hebrew flow failed (non-gating)'). The sweep found no retry or failure line in 8 recent ios-e2e logs (152769324669 to 153348175952), and all 8 printed 'media self-test (ios): PASS' and 'host check: PASS'.

### N7 (Hebrew core one run): Run the iOS Hebrew core flows 01/06/10/15 in one Maestro run and gate each from JUnit
- Size: M
- Remaining: Replace the 4 separate Maestro calls (ios-e2e.sh:184-190) with one run that writes --format junit, for example through a he-core tag. Write the existing per-flow gate files (hebrew-01-first-run ... hebrew-15-settings-persist) with junit-gate.py, so the GATES names and the summary stay the same. Keep the old order, because state carries between flows. No timeout changes. Optional: do the same in hebrew-android.sh. This buys back time on ios-e2e, which uses 76-107 of its 120 min.
- Verify: Update iosE2eScripts.test.js so it fails on the old loop. The next ios-e2e run prints 4 per-flow PASS gates and a shorter section.
- Evidence: Status row :106 ('Not done (proposed): run the Hebrew core flows in one Maestro run, saving 1.6–2.6 min'); row :109 (re-run took 106.7 min); promptly-ci.yml:543 (timeout 120). The iOS Hebrew core section took 461-820 s in the recent logs.

### N9 (android-e2e budget): android-e2e uses 48-53 of its 60 min: move the non-gating dark tour and startup steps to android-e2e-extra, or raise the timeout as a hang guard
- Size: S
- Remaining: Preferred: move dark-android.sh (about 4.5 min) and startup-android.sh into android-e2e-extra, which uses about 21 of its 45 min, and keep frame-play's artifact dependency. Alternative: timeout about 70 min, with the same 1.14x rule as ios-e2e. Fix the stale comment at promptly-ci.yml:195 ('about 40 of its 60 minutes').
- Verify: The next android-e2e run has at least 10 min of headroom, or a test pins the new timeout. Every gate is still PASS and frame-play is green.
- Evidence: promptly-ci.yml:144 (timeout 60), :195. android-e2e took 48-53 min over the last 7 runs, and the apt stall ran it out of time on 3a66984 and 191a219 (Status row :97).

### N8 (timeout headroom): Measured headroom for two gating waits near their limits (iOS 02 editor-body, Android 13 take-delete/retake scroll)
- Size: S
- Remaining: iOS 02-script-crud editor-body wait: 10 s to about 20 s (measured up to 9.4 s, 94%). Android 13-take-retake-delete scrollUntilVisible: give it an explicit measured timeout (measured up to 15.0 of the default 20 s). Update safeZoneScroll.test.js, which caps other scrolls at 20 s. No retries added. The safe-zone 40 s change is the precedent.
- Verify: Jest pins. NEAR-TIMEOUT for these steps is under 50% on the next runs.
- Evidence: .maestro/02-script-crud.yaml:16-19; .maestro/13-take-retake-delete.yaml:64-68, :89-92. NEAR-TIMEOUT lines in jobs 153153788192 (9.4/10 s) and 153108952395 (15.0/20 s).

### B45/B66 negative proof: Prove that a promoted gate fails CI (broken testID in flow 05) and, optionally, that the build-log artifact uploads on a compile error. Revert with new commits.
- Size: S
- Remaining: Commit 1: break a testID that camera flow 05 uses. android-e2e must go red with '::error::promoted e2e group(s) failed ... camera-05-export'. Commit 2: a revert commit, never a history rewrite, followed by one fully green promptly-ci run. Optional B66, as a separate commit because a compile error stops e2e from running: a deliberate Android compile error, then check that the promptly-android-build-log artifact exists, then revert. Record the run IDs in the tally and QUALITY_CHECKLIST, and delete 'Still to do' at tally:40-41. Do not stack other changes being verified on these commits. Merged from B45-break and N14.
- Verify: Red run: the gate error line, plus the artifact listed through gh api (artifact listing works; downloads are blocked by the proxy). The revert run is fully green. That is 2 Android cycles, plus 2 for B66.
- Evidence: e2e-gating-tally.md:40-41 ('Still to do for B45's own check ... Not done here'); Status row :78 (B66 'Not proven with a deliberate compile error').

### DOC-TRUTH (status order + stale headers): Make the backlog Status table read correctly top to bottom, and fix the stale 'never run' / 'pending' text
- Size: S
- Remaining: Status rows :112-115 are 12-14 rows placed after the 12-16 row :111. Under the 'later rows win' rule they wrongly reopen B58 (done :82), B69 (done :94), B62/B108/B109 (B109 closed :103) and B101. Move them into time order, or mark them superseded. Same docs pass: tally:5 ('Nothing below has run on CI') and :43; the .maestro/README.md '(new, non-gating)' labels at :111-115 and :203, and 14-deep-links.yaml:4; the 'NEVER RUN' headers in offline-android.sh:2, upgrade-android.sh:2 and promptly-upgrade.yml:1-2; promptly-ios-stress.yml:6-8 (says the duration was never measured); the android-e2e.sh:191 comment; ai-proxy.md:102-108 'CI result: pending' becomes MISSING, from run 49773486685 ios-build (do not add the entitlement, which needs F2). Merged from DOC-status-order, N11 and B112-doc. Comment edits to scripts touched by N1, N2 or N9 go in those commits.
- Verify: Docs and comments only. npx jest (shellBash32, iosE2eScripts, maestroCiCoverage, storeClaims, appReviewNotes) stays green. Read the table top to bottom: it gives the current state of every B item.
- Evidence: autonomous-backlog-2026-12-13.md:111-115 against :82, :94, :103; e2e-gating-tally.md:5, :43; docs/architecture/ai-proxy.md:106-107.

### DOC-QC: Bring QUALITY_CHECKLIST.md and DEVELOPMENT_PLAN.md up to 2026-12-17
- Size: S
- Remaining: DEVELOPMENT_PLAN.md:3 says 'Last updated 2026-12-14' and :80 says '2109 app tests' (the checklist says 2383). Add a 'Day 2026-12-16/17' checklist row: iOS new-flows gate (e063361/60c82d3, run 49773486685), the 120-min ios-e2e limit, the Safari warm-up, the host-tools stall fix, B109 closed, plus tonight's promotions. Cite emulator evidence in the stale rows: :57 B55, :58 the self-test mux offset, :68 B85 reviewed, :80 B51, :86-87 support channel decided and B108. Re-check DEVELOPMENT_PLAN :93-95 and :161-162 against the code before rewording them. Every device item stays marked not tested. Best done last tonight, so it includes the new run IDs.
- Verify: Docs only. Spot-check each cited run/job ID with gh api. npx jest scripts/__tests__ stays green.
- Evidence: DEVELOPMENT_PLAN.md:3, :80; QUALITY_CHECKLIST.md:39-40 (last row is 'Day 2026-12-15'), :57-58, :68, :80, :86-87.

### DOC-SC: Refresh the stale store-compliance rows B3, B4, D1 and B2 and record the URL check
- Size: S
- Remaining: B3 says GAP, but quotaFor uses a one-time 'credits_total' key (server/src/handler.ts:99). B4: the paywall now shows lifetimeNoteNoAi when AI is off (paywall.tsx:269). D1 says GAP, but studio.tsx:211-214 has the report action. B2 is a real mismatch (server/src/types.ts:26 says 'non-consumable', pricing-model.md says consumable): re-label it as an AI-only decision under F10. A8/C1/E5: add the 2026-12-17 result (main is still b4c5b02, and apps/promptly returns 404 on main). Do not change the conclusions that need a founder decision.
- Verify: Docs only. Each row cites file:line. storeClaims and the doc tests stay green.
- Evidence: docs/launch/store-compliance-checklist.md:44-46, :73; server/src/handler.ts:97-99; src/app/paywall.tsx:269; src/app/studio.tsx:211-214; server/src/types.ts:26.

### B108: Review the app-icon home-screen and launcher shots from the CI logs and close the checklist row
- Size: S
- Remaining: The shots are already printed into the job logs as base64 SHOT blocks: ios-e2e.sh:163 for b108-ios-home-light/dark, and android-e2e-extra through print-failure-shots. Decode them from the run 49773486685 logs (artifact zip downloads are blocked by the proxy, but logs work). Review the icon in light and dark, then write the finding in QUALITY_CHECKLIST.md:86 and a status row. If the icon looks wrong, file a follow-up; regenerating the icon is not part of this item.
- Verify: Shots decoded and viewed (emulator and simulator only). The checklist row cites the job IDs.
- Evidence: .github/scripts/ios-e2e.sh:150-164; .github/scripts/android-e2e-extra.sh:77-80; Status row :53 (B108 partial). Checked tonight: the artifact zip redirect to blob.core.windows.net is refused by the proxy (403).

### N15 (Node 20 actions): Move the SHA-pinned actions off Node 20 (checkout, cache, upload-artifact, download-artifact)
- Size: S
- Remaining: Bump to the Node-24 majors, pinned by SHA resolved through gh api. Check download-artifact v5's path behaviour on frame-play and store-screenshots. Update setupMaestro.test.js and the other SHA pins. Low priority: CI passes under the forced Node 24 today.
- Verify: The next promptly-ci run is fully green with no Node 20 warning, and the artifact consumers (frame-play) still find their files.
- Evidence: Every job log ends with '##[warning]Node.js 20 is deprecated ... actions/cache/restore@0400d5f, actions/checkout@11d5960, actions/download-artifact@d3f86a1, actions/upload-artifact@ea165f8' (android-e2e 153349778560, ios-e2e 153348175952).

## B. Can progress tonight (needs CI runs over time)

### N5 (06-paywall-links iOS): Measured Terms wait for iOS 06-paywall-links, then drop its --non-gating exemption
- Size: S
- Remaining: Raise only the two `notVisible paywall-title` waits (06-paywall-links.yaml:37-40, :51-54) from 15 s to about 2x the slowest measured pass, around 35 s. Keep the open-then-close warm-up and add a Jest pin. When NEAR-TIMEOUT stays under 50% of the new limit for 5-6 consecutive ios-e2e runs, drop `--non-gating 06-paywall-links` (ios-e2e.sh:107) and update the flow header, the README and the tally. Put the timeout change in the same commit as IOS-GATES/N7 to save iOS cycles. Merged from B45-06ios and N5.
- Verify: --timings-only output over successive ios-e2e runs (about 85 min each, so 3-4 tonight at most). Then junit-gate prints '06-paywall-links PASS (gating)'. Promotion will probably land after tonight.
- Evidence: ios-e2e.sh:76, :107; e2e-gating-tally.md:38 (the rule allows promotion 'after a measured change'). Measured waits: 11.4, 12.9, 13.3 and 16.9 s against a 15 s limit; 25.5 s with Safari left running (Status rows :105-111).

### N13 (B52/B48 upgrade + offline): Build a green record for promptly-upgrade (upgrade path and offline pass) against current builds, then fold it into CI
- Size: M
- Remaining: It has run only twice (49176160130, 49214478764), both before 12-15. Dispatch it with new_run_id=49773486685 and the oldest unexpired old APK (7-day retention), then with other pairs, until 5 green runs. Then gate it, or move it into promptly-ci as a job that is not continue-on-error. The header fix is in DOC-TRUTH. It is not a release workflow.
- Verify: Each dispatched run prints 'upgrade path: PASS (script and settings kept across the update)' and 'offline pass: 4 passed, 0 failed'. Run IDs go in the tally.
- Evidence: .github/workflows/promptly-upgrade.yml:1-4 ('once it has a record of green runs it can move into android-e2e and gate'); job 151401599191: 'upgrade path: PASS', 'offline pass: 4 passed, 0 failed'.

### B62: Flow 14 late export sheet: try to catch a traced failure, then close B62 under a written rule and remove the temporary [navtrace] code
- Size: M
- Remaining: Dispatch promptly-ios-stress with more flow-14 rounds (for example 60; free on the public repo) once or twice. If a round fails, read the trace next to the round-1 baseline. If none fails, write a closure rule like B109's (N clean rounds) and close B62 without a cause. Then, in one commit, remove src/services/navTrace.ts, src/components/NavTrace.tsx, the _layout.tsx wiring, .github/scripts/ios-navtrace.sh and their tests. The trace prints console.info lines in release builds. Merged from both B62 entries.
- Verify: Stress summary shows N of N or a captured trace. After removal: npm run typecheck/lint/test and a green ios-e2e with flow 14 still gating.
- Evidence: src/services/navTrace.ts:1-8 ('temporary', 'Remove once B62 is closed'); Status rows :87-90 (60 of 60 stress rounds and every core run passing since d79e169); QUALITY_CHECKLIST.md:40.

### B101 (N12): Prove the store-screenshots 'reuse the CI simulator app' path and compare-apps
- Size: S
- Remaining: At one commit, let promptly-ci finish js and ios-build, then dispatch promptly-store-screenshots (intl=true) so job app reuses that run's promptly-ios-sim-app (CI_APP_WAIT_MINUTES=85 has never run). Optionally run once with rebuild=true to exercise compare-apps. It only produces artifacts; there is no upload. Record the run IDs and fix Status row :113.
- Verify: Log line 'Simulator app: reused from promptly-ci run <id>', build-app skipped, 7 languages x iPhone/iPad 5/5, frame green; compare-apps summary when rebuilt. Depends on macOS runner capacity.
- Evidence: Runs 49341426993 and 49385417784 failed (build-app got no macOS runner, then frame failed); Status row :113 ('the reuse path is unproven'); promptly-store-screenshots.yml:91.

### VF-E2E: Non-gating Android emulator flow that records a Voice Follow take and screenshots the record screen's status pill
- Size: M
- Remaining: Add an android-e2e-extra flow: select Voice Follow (the API 34 emulator shows mode-voice), record a few seconds, stop, then screenshot the record screen with the pill and the take screen through SHOT blocks. Log whether the take was saved with or without sound. This would be the first e2e run of the Android Voice Follow finalize path. If the emulator recognizer errors with no speech, record that as the finding; do not force it. Non-gating, emulator only, no claim about recognition quality.
- Verify: The extra job log prints the flow result and the decoded shots; review them by eye. Probably 1-2 Android cycles to stabilise.
- Evidence: QUALITY_CHECKLIST.md:68 ('The Voice Follow status pill is not reached by any CI flow'); .maestro/README.md:65-72; .maestro/13-take-retake-delete.yaml:23-47 (only selects the mode).

### N6 (06 stress sample): Optional: promptly-ios-stress part that samples 06-paywall-links per Safari warm-up variant
- Size: M
- Remaining: New input and part 4 in ios-stress.sh: N rounds each with no warm-up, open-then-close and Safari left running. Print the Terms-wait time per round and the pass count per variant. State which variants a stress job actually reproduces (a truly cold Safari launch happens once per boot). Do it only if N5's runs leave the question open.
- Verify: Dispatched stress run summary with a per-variant table, recorded in the Status table.
- Evidence: Status row :106 ('Not done (proposed): ... a stress-job sample of 06-paywall-links per warm-up variant'); ios-stress.sh:1-10.

### B104: Report-only iOS cold-start median in promptly-ios-stress
- Size: S
- Remaining: Add a one-line first-render log marker (the pattern of the navtrace boot line; keep it if navtrace is removed) and a startup-ios.sh that prints the median of 5 launches, in promptly-ios-stress only, not in ios-e2e. No gate. Low priority.
- Verify: Jest test for the script; a dispatched stress run prints the median.
- Evidence: autonomous-backlog-2026-12-13.md:904-909; Status row :54 (deferred: 'no honest simulator first-frame metric without app code').

### B87-ios (new): Optional: report-only iOS accessibility-label sweep, matching the Android B87 step
- Size: S
- Remaining: B87 counted unlabeled clickables on Android only ('iOS not wired'). Add the same report-only count (Home, Setup, Record, Settings) to promptly-ios-stress or the iOS tour, not to ios-e2e, which is near its time limit. This feeds the Accessibility Nutrition Labels draft (B88/F8). Report only.
- Verify: A dispatched stress run prints per-screen counts; a Jest script test.
- Evidence: Status row :63 (B87 'emulator, English; iOS not wired').

### B118: Low priority: mixed Hebrew/English (RLM) and word-highlight burn-in cases in the Android media self-test (JS side only)
- Size: M
- Remaining: Add the cases with frame-decode checks to src/services/mediaSelfTest.ts / flow 16. Skip the iOS native 'insert each track with its own length' change tonight (native, needs a phone). Burn-in is OFF in production, so launch value is low.
- Verify: Android flow 16 in CI passes with the new cases. Reported as Not tested on a device.
- Evidence: autonomous-backlog-2026-12-13.md:1020-1029; Status row :60 (only the note was done).

## C. Waiting on an event

### B1: Every commit pushed tonight gets a fully green promptly-ci run, with its run ID in QUALITY_CHECKLIST.md
- Waiting for: Each push's CI run. HEAD 7593af5 is docs-only and has no check runs; the last code commit 60c82d3 is green (run 49773486685). It needs macOS runner capacity, which has dropped iOS jobs before (B105 not in place).

## D. Blocked (founder, phone or other)

| Item | Title | Blocker |
|---|---|---|
| B41 | FAQ free-takes answer and the counting point | F6: the founder chooses whether a free take is counted at Voice Follow start or at save. After that it is S and autonomous. |
| B105 | Re-run iOS jobs once when no macOS runner is acquired | Needs a new workflow with actions: write on GITHUB_TOKEN; it was deferred for founder approval, and the repo's Actions settings return 403 from here. |
| PAY-A2 | Subscription name, duration and auto-renew on each paywall plan option | A paywall copy and disclosure change in 7 locales; it waits for the founder's paywall decisions (F5, F3 prices, F11-style wording calls). |
| LEGAL-PAGES-LIVE | Privacy, terms and support URLs actually served (A8/C1/E5) | Done 2026-12-27: approved by the founder, `main` 7d09ec3, Pages deployed. Opening the links in a browser is the founder's (github.io cannot be reached from here). |
| B83 | Free-take counter that survives reinstall (Keychain) | Founder privacy decision. |
| B89 | Landscape takes | A scope change, and it needs a phone. |
| B85/B86-phone | Contrast over bright scenes and large-text clipping on a real phone | A real phone (F12). |
| B117 | Native media fixes (iOS passthrough mux, AAC offset, cancel decode, Android focus) | Native behaviour must be confirmed on a phone; F14 sequencing. |
| B119 | Behaviour-preserving refactors | Post-launch by design; it conflicts with the screen items. |
| B122 | Clear the 'native review pending' flags | F15 native-speaker sign-offs. |
| F1 | Final name (bundle ID and package decided 2026-12-27: `com.borderpixel.teleprompter`, `DECISIONS.md` D13) | Founder naming decision. |
| F2 | Production secrets, App ID capabilities (App Attest), TestFlight/Play internal | Founder credentials and upload approval. |
| F3 | RevenueCat, store products, prices, subscription group, sandbox matrix (A5, A10, B6, E4) | Founder prices and store accounts, plus a phone. |
| F4 | What Pro contains in v1 | Founder answer. |
| F5 | Hide 'View Pro plans' without Voice Follow | Founder decision 2. |
| F6 | When a free take is counted | Founder choice. |
| F8 | Store console forms (C5, C7, D3, C6 on upload), legal review, submission | Founder store accounts and legal representations. |
| F9 | Crash reporter and analytics | New data processor and possible spend. |
| F10 | AI enablement (incl. B2 credit-pack type, D4, C2 AI points) | Founder decision plus spend and credentials. |
| F11 | 'Never lose your place' and Photos vs Gallery | Founder wording call. |
| F12 | Real-phone test pass (REC-02 overlay, A/V sync, Voice Follow latency, mirroring, VoiceOver/TalkBack, iPad) | A physical phone or iPad. |
| F13 | Android extractWav float PCM | A phone with a float-PCM decoder. |
| F14 | Expo SDK 58 patch (audit findings) | The founder sequences it after the first phone test. |
| F15 | Native-speaker review of 5 locales and the Hebrew copy | Reviewers (spend) and a phone with a screen reader. |
| F16 | Real-device store captures and the preview video (E6) | A phone and a person on camera. |
| F17 | Translated privacy and terms pages | Legal approval of the translations. |
| F18 | OTA updates | New native dependency and possible spend. |
| F19 | Scope additions (Take mode, .docx import, auto captions, segmented recording) | Founder prioritisation. |
| F20 | Italian UI and listing | Founder decision on v1 language scope. |

## Critic's notes

Read-only critique; no files were changed. Checked tonight: git log (HEAD 7593af5, which is docs-only on top of 60c82d3), the Status table rows 32-115, the tally, ios-e2e.sh:107, android-e2e-extra.sh:2-5/:275, promptly-ci.yml continue-on-error lines (:86, :123, :202, :255) and timeouts (:144, :543), ai-proxy.md:102-108, data-safety-android.md:41-49/:86-90, the store-compliance GAP rows, and the B3/B4/D1/B2 code references. All of them match what the sweeps said.

Dedupe: B51-B56-promote with N1; B45-06ios with N5; NEW-ios-e2e-time with N7; B52-B48-rerun with N13; B101 with N12; B121-followup with N10; DOC-status-order with N11 and B112-doc; B45-break with N14; the two B62 entries into one. Dropped as already done per the Status table: B47 (row 52; CI builds have no EXPO_PUBLIC_* flags), B58, B65, B76, B49, B69/B70, B109 and F7.

Correction to the sweeps: CI artifact zip downloads are refused by the proxy (blob.core.windows.net returns 403). Only job logs are readable from here, so B108 and VF-E2E must use the base64 SHOT blocks in the logs.

Scheduling advice for a 04:00 start: each iOS cycle is about 85 min, so expect only 3-4 iOS runs, and Android about 50-60 min per run. Batch the ios-e2e.sh changes (IOS-GATES, N7, the N5 timeout) into one commit. Batch the promptly-ci.yml changes (N1, N2, N9, N10, C9-PERMS) into another. Keep the B45 break/revert commits on their own, so a red run is never ambiguous. Do the docs (DOC-TRUTH first, DOC-QC last) without waiting on CI. Dispatch the stress, upgrade and store-screenshots workflows while the push runs are busy, keeping in mind that they compete for macOS runners.
