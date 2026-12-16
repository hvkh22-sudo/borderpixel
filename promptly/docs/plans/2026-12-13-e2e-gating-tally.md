# E2E gating tally (B45) and new non-gating checks (B51, B53-B56), 2026-12-13

Evidence for the flows promoted to gating, read from CI job logs (`gh api repos/hvkh22-sudo/borderpixel/actions/jobs/<id>/logs`)
on branch `claude/youthful-volta-vdsr0x`. "First try" means the log has no `retrying once` and no `failed` line for the flow.
Nothing below has run on CI with the new gating yet: the first run on the pushed commit is the check.

## Promoted (gating from the next push)

| Group | Platform | Evidence | Runs (promptly-ci run IDs) |
|---|---|---|---|
| Camera 03 record, 04 captions | Android | 25 of 25 consecutive runs, first try. Flow 03 and 04 ran in each (`Run shared/record-timed-take.yaml... COMPLETED` 3-4 times per log, `04-7-result` once). 03/04 changed in eabfecc (Add captions asserted only where shown); the emulator path runs the same steps (run 49156879026: `Run flow when id: take-captions is visible... COMPLETED`). | 47614118279, 47614412110, 47628468734, 47636549240, 47643877560, 47705285190, 47707195044, 47716818114, 48179405554, 48192666973, 48206732908, 48207426982, 48217145290, 48230438297, 48242486044, 48391600374, 48410551793, 48420218949, 48443929958, 48584434097, 48594967470, 48599869900, 49151135913, 49156879026, 49165963576 |
| Camera 18 best take | Android | 7 of 7 consecutive, first try, since the take-note fix d5faa56. Its first run (48420218949) failed twice on the note after a restart, and d5faa56 (the head of the next run), "fix(takes): save the take note 600 ms after typing stops", fixed what it caught. Meets the backlog's 5-consecutive bar. | 48443929958, 48584434097, 48594967470, 48599869900, 49151135913, 49156879026, 49165963576 |
| Hebrew 07 (RTL tour) | Android | 17 of 17, first try (`--- Hebrew / RTL (07)` present, no retry or failure line). | 48179405554 to 49165963576 (the 17 android-e2e runs listed above from 48179405554 on) |
| Hebrew core 01, 10, 15 | Android | 8 of 8 `PASS` lines each, every run since the loop was added. | 48420218949, 48443929958, 48584434097, 48594967470, 48599869900, 49151135913, 49156879026, 49165963576 |
| Safe-zone 19 (he and en) | Android | 6 of 6 `screenshot taken` for both, every run since the flow was added (e197bdb). | 48584434097, 48594967470, 48599869900, 49151135913, 49156879026, 49165963576 |
| Media self-test (flow 16 exit, app report PASS, host check PASS) | Android | 16 of 16 consecutive (all three). The first run, 48179405554, failed (flow exit 1, no ffmpeg on the host); ffmpeg is installed by the job since. | 48192666973, 48206732908, 48207426982, 48217145290, 48230438297, 48242486044, 48391600374, 48410551793, 48420218949, 48443929958, 48584434097, 48594967470, 48599869900, 49151135913, 49156879026, 49165963576 |
| Hebrew core 01, 10, 15 | iOS | 6 of 6 `PASS` lines each (job `ios`, before the split into ios-build/ios-e2e). | 48420218949, 48443929958, 48594967470, 48599869900, 49151135913, 49156879026 |
| Media self-test, flow 16 exit only | iOS | 9 of 9 consecutive `self-test flow exit: 0` (the four runs before, 48179405554-48207426982, failed). The report and host check stay reported: the host check depends on ffmpeg from Homebrew. | 48217145290, 48230438297, 48242486044, 48391600374, 48410551793, 48420218949, 48443929958, 48594967470, 48599869900 (also 49151135913, 49156879026) |
| Flows tagged `new` (01 first-run checklist, 02 editor undo/redo, 06 paywall links, 12 licenses and diagnostics, 13 retake and delete, 14 deep links not found), as one gate `new-flows` (promoted 2026-12-15) | Android | Every android-e2e run since each flow's last change passed, first try (the step has no retry): 01, 12 since bbe6db2 and 06, 14-not-found since 7e1d525: 11 of 11; 02 since 0f12afa: 7 in a row after one failure on 71b6e9d; 13 since its fix in cdb609d: 6 of 6 (it failed the 5 runs before the fix). Same step, order and state as these runs. | 49196455204 (bbe6db2), 49204129250 (283c021), 49214478754 (76bb7a5), 49341426858 (71b6e9d), 49359107133 (52e051b), 49360909000 (cdb609d), 49384301142 (c45aa88), 49385088413 (af0f0d9), 49385417803 (bd4c6fd), 49409988832 (e4bd194), 49410920135 (acc191c) |
| iPad flow 20 (store path, record entry without a camera, paywall), portrait and landscape, as gate `ipad-flow20` (promoted 2026-12-15) | iOS (iPad Pro 13-inch (M5) simulator, iOS 26.5) | 9 ios-e2e runs in a row with both orientations PASS since the landscape fix (the record tap in `11-store.yaml` and `shared/new-script-to-prepare.yaml` runs only while Setup is not shown); the 5 runs before it (7e1d525, ecb4d50, 7e60f09, 283c021, 76bb7a5) and 52e051b failed landscape only. The 20-*.png shots of ebdd4a7 were reviewed in both orientations: Setup, Record (no camera), the paywall, the paywall after Restore and Subscription are usable, nothing cut off. The step has no retry. A missing iPad simulator is now an `::error::` and the gate reads DID NOT RUN. The iPad tour stays screenshots only. | 49410920135 (acc191c), 49437208535 (9d6392b), 49438197447 (7abfb59), 49457639377 (d4866e6), 49483007928 (d79e169), 49494579317 (c795861), 49510311145 (3e6e99f), 49515640013 (c6e16f5), 49542480673 (ebdd4a7) |
| Camera 05 export (save, upgrade note, share sheet, SRT button) as gate `camera-05-export` (promoted 2026-12-15) | Android | No `05-export: retrying once` or `05-export failed` line in any android-e2e run since its B47 steps were added (7e1d525), and the results table (printed since bbe6db2) shows `PASS` first try in all 26 runs that reached it. The SRT button is asserted every run; the upgrade note is optional by design (shown once, only where Voice Follow works). Keeps the camera group's single retry; a pass on the retry prints a `::warning::`. | android-e2e of 49196455204 (bbe6db2) to 49542480673 (ebdd4a7): every run in that span whose android-e2e reached the camera group |
| Hebrew 06 paywall as gate `hebrew-06-paywall` (promoted 2026-12-15) | Android, iOS | `Hebrew 06-paywall on Android: PASS` in all 33 android-e2e runs that reached it and `on iOS: PASS` in all 15 iOS runs that reached it (job `ios-e2e`, or `ios` before the split), since 7e1d525 added the B48 steps (Terms, Privacy, Manage subscription). No retry. | 7e1d525 to ebdd4a7 (Android: every android-e2e run that reached the Hebrew step; iOS: 7e1d525, ecb4d50, 7e60f09, 283c021, 76bb7a5, 52e051b, acc191c, 9d6392b, 7abfb59, d4866e6, d79e169, c795861, 3e6e99f, c6e16f5, ebdd4a7) |
| iOS flows tagged `new` except 06-paywall-links (01 first-run checklist, 02 editor undo/redo, 12 licenses and diagnostics, 13 retake and delete, 14 deep links not found) as gate `new-flows` (promoted 2026-12-16) | iOS (iPhone 17 Pro simulator, iOS 26.5) | Each of the five passed all 12 ios-e2e logs saved from c795861 to 1eb68dc's re-run. The group step passed 6 runs in a row (faf6248 to 1eb68dc). The gate is read per flow from Maestro's JUnit report by `junit-gate.py`, and a missing report or flow fails it. 06-paywall-links still runs in the same step and is printed, but does not gate: it failed c795861 and 6171cf5 at Safari's first launch, then passed 5 of 5 with the open-then-close Safari warm-up (and once with Safari left running, at 25.5 s), but its Terms step was slow in 4 of the 5: the wait for Safari to cover the app took 11.4, 12.9 and 13.3 s of 15, and the Terms tap 17.8 s. Same step, order and state, no retry. | ios-e2e of c795861, 3e6e99f, c6e16f5, ebdd4a7, 3a66984, 6171cf5, faf6248 (49633981765), 0586205 (49684191363), 9fa372a (49701110166), cb3142d (49714932597), 1eb68dc (49734561006, 49749160721) |

Mechanism: each promoted group writes `e2e/gates/<name>` (Android) or `e2e-ios/gates/<name>` (iOS), 0 = pass.
`android-e2e.sh` and `ios-e2e.sh` print a "promoted groups" table and fail the job with `::error::` when a gate failed or its file
is missing (the group did not run). The core flows' exit code still wins, then (Android) the B46 app-crash check, then the gates.
The camera group keeps the single retry it always had; a gated flow that passes only on the retry prints a `::warning::`.

## Not promoted

| Group | Why |
|---|---|
| Hebrew 07 on iOS | Not in the backlog's list; it needs a retry after the simulator reboot (driver start-up) and failed in 47578153584. |
| iOS self-test report and host check | Host check needs ffmpeg from Homebrew; it failed for missing files in 4 runs before 48217145290. |
| Flow 14 deep links on iOS | Failed 3 of the 14 iOS runs that ran it (48192666973 to 49156879026): 48207426982, 48443929958, 49156879026. |
| iPad tour | Screenshots only (flow 20 was promoted on 2026-12-15, see above). |
| 06-paywall-links on iOS | Runs in the gated new-flows step but is left non-gating by `junit-gate.py`. With the open-then-close Safari warm-up it passed 5 of 5, but its Terms step was slow in 4: up to 13.3 s of the 15 s wait, and a 17.8 s tap. Promote it, or drop the exemption, only when the NEAR-TIMEOUT lines show that wait well under its limit, or after a measured change to it. |

Still to do for B45's own check: one CI run with a deliberately broken testID in a promoted camera flow must fail android-e2e
(then revert), followed by one full green run. Not done here (no push or dispatch from this session).

## New checks (job android-e2e-extra, non-gating, never run on CI)

Script `.github/scripts/android-e2e-extra.sh`, flows in `.maestro/extra/`, fixtures in `.maestro/fixtures/`. A separate job on its own
emulator, because android-e2e already uses about 40 of its 60 minutes (runs 49156879026: 39 min, 49165963576: 44 min). The script
always exits 0; results go to `e2e-extra/results.txt` and the job summary. Promote a check into android-e2e.sh after 5 consecutive passes.

| Item | Check | Expected first-run risks |
|---|---|---|
| B51 | Camera and mic revoked (`launchApp` permissions): permission screen, refuse the system dialog, Back. Save to Photos with no media permission: a status message, no crash line for the app. | Permission-controller ids on API 34. |
| B53 | `bmgr backupnow` with the local transport, `pm clear`, `bmgr restore <set> <pkg>`: the script is back, a file in the app's cache is not. | The restore-set token, the backup service being inactive on the image. |
| B54 | SIGKILL while recording, relaunch: `home-recovered` notice and the take listed. ffprobe result on the killed file is reported (a partial MP4 without its index is expected to be unplayable). | Recording file path (`files/recordings`). |
| B55 | Marker script recorded; `overlay-check.py` compares text-edge density of recorded frames with a screenshot taken while recording (positive control). Emulator evidence only; F12 stays open. | Thresholds were set on synthetic ffmpeg images only. |
| B56 | `.txt` and `.md` through Create › Import (DocumentsUI, Downloads), a backup through Settings › Privacy › Import twice: one script, then "already in Promptly", one copy in the Library. | DocumentsUI labels, whether `.md` is offered under the `text/*` filter, MediaStore indexing of pushed files. |
