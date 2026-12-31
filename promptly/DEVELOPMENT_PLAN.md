# Development plan

Last updated: 2026-12-27. Statuses below cite `QUALITY_CHECKLIST.md` rows (quoted by their first
column) or files; per-item status of the 2026-12-13 backlog is in the Status table of
`docs/launch/autonomous-backlog-2026-12-13.md`. **Nothing in this plan has been run on a phone.**

## Milestones
| Phase | Scope | Status |
|---|---|---|
| 0 Environment | Repo, Expo SDK 58 scaffold, deps | ✅ done (Linux cloud container: no Xcode, no Android SDK; native builds and emulator/simulator runs happen in GitHub Actions) |
| 1 Research & spec | Market, pricing, feasibility, PRD | ✅ docs written (store pages could not be fetched directly — see research caveats) |
| 2 Technical PoC | Record + overlay + Voice Follow coexistence on devices | 🟡 native code compiles and the app runs on the CI Android emulator and iOS Simulator (QUALITY_CHECKLIST "Runs on Android emulator", "E2E on emulator / simulator"); **device PoC not run** (backlog F12) |
| 3 Design system & navigation | Tokens, components, all main screens | ✅ implemented; screens reviewed from CI screenshots in light, dark, large text and Hebrew (QUALITY_CHECKLIST "Dark mode", "Large text", "Localization framework + RTL flag"); not seen on a device |
| 4 Recording engine | State machine, VisionCamera screen, finalize/recovery, preview, export | 🟡 unit- and screen-tested; record → take → export runs on the emulator's virtual camera (camera flows 03/04/18 gating since the 2026-12-13/14 night, QUALITY_CHECKLIST "Night 2026-12-13/14 additions"); overlay absence has Android emulator evidence only and mux timing Android emulator / iOS Simulator evidence only (QUALITY_CHECKLIST "Overlay absent from recording", "A/V sync"); video/audio quality, A/V sync and overlay absence not checked on a device |
| 5 AI features | Aligner + controller, speech wrapper, captions pipeline, Studio + proxy | 🟡 logic tested; AI off (`server/wrangler.toml` `AI_ENABLED = "false"`; store builds carry no AI URL, guard test on `eas.json`); live speech recognition and a live model call never run |
| 6 Monetization | Entitlements, paywall, restore, manage | 🟡 implemented and tested; only Voice Follow is Pro (10 free takes); store products and RevenueCat not configured (backlog F3) |
| 7 Stabilization | Device matrix, profiling, accessibility audit | 🟡 accessibility audit code-level (`docs/design/accessibility-audit.md`), CI stress and mutation runs (QUALITY_CHECKLIST night rows); device matrix (`docs/testing/device-matrix.md`) not run |
| 8 Beta | TestFlight / Play internal testing | ⬜ workflows written; need the founder's secrets and approval (QUALITY_CHECKLIST "TestFlight / Play internal workflows", backlog F2) |
| 9 Launch prep | Store assets, policy, review notes | 🟡 paste-ready listing files for 7 languages in `store/metadata` and `store/play` (es, pt-BR, fr, de, ar are machine drafts awaiting native review); CI-framed screenshots (promptly-store-screenshots run 49204129186); legal pages not served yet and console forms not filled (`docs/launch/submission-open-items.md`, backlog F8) |

## Session 2 (done)
- Explicit platform support gate (Android 13+ for Voice Follow/captions; native module presence).
- `eas.json` build profiles + `docs/testing/device-poc-runbook.md` (cloud builds, no Mac needed).
- Recovered takes: duration via native module, Home notice.
- Original app icon generated from code (`scripts/generate-icons.py`).
- AI model comparison harness `server/eval` (dry run only; real run needs approval, ≤ $1.46).

## Night session (2026-10-20/21, autonomous; founder asleep)
Merged into `claude/youthful-volta-vdsr0x`, each with tests (375+ app tests, 50+ server tests), none device-verified:
- Script folders, scripts backup export + import (merge without overwrite)
- Learned speaking rate; recording presets (vertical/landscape/60 fps)
- Microphone check sheet (expo-audio metering, verdicts, input name)
- Captions: long takes (Android chunked recognition), word-by-word highlight (free since F7, preview + native burn-in), Soft Box + Pop styles
- Recording reliability: session controller, races, records directly into documents dir, watchdogs
- Performance: per-paragraph teleprompter rendering, faster aligner, memoized lists, debounced search, faster startup
- Accessibility pass (labels/actions/contrast/targets/announcements)
- Bluetooth/keyboard remote (native key capture iOS + Android; record toggle opt-in)
- AI proxy device integrity (App Attest / Play Integrity, mode `report`)
- Maestro E2E flows (Android device + iOS simulator), Hebrew founder checklist
- iOS permission prompts localized (en/he); landing page (en/he) at apps/promptly/
- Three bug reviews (9 + 10 + 2 fixes); two native-module reviews
- iOS 'separate' audio fallback for Voice Follow + Diagnostics screen (overrides, local log)
- First-take guidance (Home checklist, setup/record/take tips); Hebrew copy polish + glossary in he.ts
- GitHub Actions CI (`.github/workflows/promptly-ci.yml`): JS checks + Android `assembleDebug` +
  iOS simulator build (unsigned). First time the native code is compiled; results tracked in QUALITY_CHECKLIST.md

## CI + emulator/simulator session (2026-10-21/23)
- `.github/workflows/promptly-ci.yml`: JS checks; Android release APK (sideloadable test build);
  Android emulator + iOS Simulator Maestro runs (English 01/02/06 gating; camera 03–05 and Hebrew 07
  reported); failure screenshots printed into the job log (`.github/scripts/`).
- Native code compiles on both platforms; 4 Kotlin compile errors and 7 runtime issues fixed.
- Found and fixed on the emulator/simulator: RTL text in TextInputs sat on the left edge (both OSes);
  English sample script in a Hebrew UI; Hebrew missing from speech languages; bare "he" locale (iOS).
- All screens reviewed in Hebrew on both platforms (screenshots); app cold start ≈0.8–0.9 s on the
  emulator (relative only).

## Next actions (in order, 2026-12-18)
Founder-owned items are listed with their backlog ID (`docs/launch/autonomous-backlog-2026-12-13.md`,
"Founder-blocked").
1. **Real-phone pass (F12):** sideload the CI test APK and run `docs/testing/founder-checklist-he.md`;
   on iPhone, `docs/testing/iphone-first-test-he.md` once a signed build exists (needs F2). REC-02
   (overlay absent from the saved file) is still a release blocker on both platforms (the B55 gate is
   Android emulator evidence only).
2. **Credentials and builds (F2):** the 5 GitHub secrets, then the TestFlight and Play internal runs.
3. **Store setup (F1, F3, F8):** first the Paid Apps Agreement (products cannot be tested before it is Active); name (decided: Camfident, D16)
   (the bundle ID and package are decided: `com.borderpixel.teleprompter`, D13), RevenueCat products and prices, console forms. Also the EU trader declaration (address, phone and e-mail
   become public in the EU; fallback: release without EU countries) and, for RevenueCat, the App Store In-App Purchase key
   (Users and Access → Integrations → In-App Purchase; not the App Store Connect API key).
4. **Legal pages:** on the site since 2026-12-27 (`main` 7d09ec3; they still say Verbelo since 2026-12-28, ef59fda; the Camfident pages wait for approval); the founder opens each URL once
   (`docs/launch/submission-open-items.md`, "Verify").
5. **Product decisions F5, F6 and F11:** decided and implemented on 2026-12-23 (`DECISIONS.md` D12;
   Jest only, not checked on a device). F4 and F7 (Pro contents, caption styles when burn-in returns) were decided
   on 2026-12-13: only Voice Follow is Pro, everything else is free (`DECISIONS.md` D9).
6. **Native-speaker review (F15)** of es, pt-BR, fr, de, ar and the Hebrew copy.
7. **AI stays off (F10, F21, F23, F24):** API key, the approved `server/eval` run (≤ $1.46), `INTEGRITY_MODE=enforce`
   and the model choice come last, after the founder turns AI on.

Earlier next actions now done: native code compiles in CI (2026-10-21); screen tours green on the
emulator and simulator (2026-10-23); device attestation in the AI proxy (implemented and unit-tested,
mode `report`, QUALITY_CHECKLIST "Known issues / risks").

## December 2026 summary (2026-12-06 → 12-21)
Details per night are in the QUALITY_CHECKLIST rows "Night 2026-12-06/07 additions" through "Day
2026-12-21 additions"; the newest backlog rows are 2026-12-25 to 2026-12-30. Current totals: 4378
app tests (`npx jest`, 264 suites; 1 skipped), 2026-12-30, and 177 server tests (Vitest),
local, 2026-12-27 (only the app ids in `wrangler.toml` changed). The latest fully green promptly-ci run is 52860726647 on a93a215
(every job, including android-upgrade, both android-e2e-wide variants, android-e2e-extra, ios-e2e and frame-play). All of this is Jest, CI
emulator or CI simulator evidence; none of it was run on a phone.

## Code review of recording → export (2026-10-28)
Fixed (unit-tested where JS; native compiled in CI, behaviour **not tested on a device**): Android back
mid-take saved a silent take; mux reported success with no audio placed and the WAVs were deleted;
Android mux placed unreadable segments untrimmed (shifting later audio); "saved without sound" was
shown as a generic message; export double tap / cancel race; recording could start before the script loaded.
Open (need a device or a design call):
- Android Voice Follow: a recognizer error (e.g. `network`) or a failed `vf.start()` leaves the rest of
  the take silent — the camera records video only. The record screen now tells the user ("Voice Follow
  stopped, and sound is no longer being recorded", `voiceAudioStopped`); on the Android emulator VF-E2E
  saw that notice after the recognizer stopped, and the take was saved with an audio stream (run 50214917761, job
  154875955211). Keeping audio after the error is not built; behaviour on a device not checked (VF-03).
- ✅ (code) Recognizer WAVs are written next to the take as `take_X_audio_N.wav` in the recordings
  directory (`persistOptions`, `src/services/speechEngine.ts`), so recovery, take deletion and Delete all
  find them. The path on a phone is not checked.
- ✅ "Saved without sound" is stored on the recording row (`audio_missing`) and shown when reopened.
- ✅ Camera error before recording: "Try again" remounts the camera, and a camera that comes back by itself returns to ready. `muxAudio` now times out (max(2 min, 3× take length)) and is handled as a merge failure.
- ✅ Android `muxAudio`/`burnInCaptions` read durations off the main thread; a cancel before the Transformer starts is honoured.
- Device-only: Media3 audio sequence starting with a gap; iOS caption text layer width slack.

## Code review: AI proxy, purchases, captions (2026-10-29)
Fixed (unit-tested; AI stays disabled): AI proxy budget reservation (concurrency/timeouts can't overshoot), free-tier budget
share, IPv6 /64 rate limit, IP limits on balance/integrity, byte-capped body, prompt tag escape, no SDK retry, hook token cap,
no-expiry entitlement = lifetime. Purchases: access applied as soon as it loads; gates don't downgrade/paywall before it
loads; purchase listener registered even if the first fetch failed; refunded lifetime no longer unlocks Pro (the lifetime
product must be attached to the `pro` entitlement in RevenueCat). Captions: trailing space while typing, unsaved-changes
prompt, shift-all no longer drops cues, empty cues not burned in, regenerate; RTL lines that start with a Latin word keep RTL
in the preview and SRT (RLM).
Open: free Voice Follow counter resets on reinstall (needs Keychain/Keystore or a server-side counter — design call; B83, deferred to the founder); mixed Hebrew/English cues now get an RLM in the burn-in payload too — verify the rendering on a device (burn-in is OFF in production; backlog B118).

## Code review: Voice Follow engine, scripts & data (2026-10-30)
Fixed (unit-tested, **not tested on a device**): tap-to-resync / Restart no longer undone by words the recognizer still
holds; the tapped word counts as unread; Hebrew niqqud / decomposed accents tokenized as one word (vocalized scripts were
never followed); Android busy/client/too-many-requests retried with backoff; late errors of a stopped session ignored; no
"lost" flash after a pause. Data: "Delete all my data" also removes export copies, imported-backup copies, scratch files and
leftover take files, and reports failures; deleting a muxed take removes its leftover original; re-importing a backup never
duplicates; restoring over a deleted script keeps the newer text as a version; favoriting no longer counts as an edit;
far-future timestamps rejected on import; deleted scripts purged after 30 days; the editor saves when the screen loses focus.
Search now ignores case, accents and niqqud for every script, and title sort uses the locale collator (done in JS after the SQL filter). Number words (13–19, tens,
hyphenated compounds, "1,000") now match digits in Voice Follow.

## Code review: teleprompter, remote, AI Studio (2026-10-30)
Fixed with tests (unit/screen tests only; none verified on a device): text reflow (rotation, font size, width) keeps the
reading line on the same text instead of the same pixel, which could jump to the end and log a false "end of script";
Timed word count treats Chinese/Japanese characters and Thai/Lao/Khmer/Burmese letters as word equivalents (a CJK script
scrolled its whole length in ~1 s); the remote no longer acts on the record screen while the paywall is on top; a timed
take started with the prompter already moved doesn't teach a speaking rate; Studio applies a draft once on a double tap,
cancels Generate when the screen closes (no paywall over another screen), names a refusal (charged, retry won't help) and
an over-long script, and keeps Run disabled until the script has loaded. Was open (low): a script with no line breaks
rendered as one text block. Fixed by B81: lines longer than 600 characters render in chunks
(`RENDER_CHUNK_MAX_CHARS`, `src/features/teleprompter/scrollModel.ts`); render cost on a device not measured.

## Code review: native media module (2026-10-30, code reading only)
Fixed (compile-checked by CI only, not run on a device): iOS caption layers drew at 4x the pixels
(`contentsScale` 2 on a pixel-sized render) — now 1, which also cuts burn-in memory; iOS remote keys
come back after the keyboard hides; remote keys are reference-counted in JS so an old record screen's
late cleanup can't switch them off for a new one; Android rejects an export that would start after
the JS runtime was torn down; a mux output that lands in scratch after the timeout is deleted.
Open, need device checks or a larger change: HDR/10-bit input re-encoded as 8-bit H.264 on both
platforms (camera HDR setting unknown); iOS mux re-encodes video instead of passthrough (slow, quality
loss); iOS burn-in inserts tracks with the file's length, not each track's (B118, burn-in is OFF in
production); very long cues had no line cap (fixed by B79: at most 2 lines of 28 characters,
`MAX_CUE_LINES` in `src/features/captions/captions.ts`); Android audio extract ignores the AAC start offset (~20–50 ms caption shift) (its per-sample boxing
is fixed: primitive buffer, output checked identical by a simulation of the loop); iOS reports no key repeat; Android may press a focused button on Enter/Space after keyboard use;
iOS stroke is about half as thick as Android's.

## Code review: captions transcription, prepare, recovery, diagnostics (2026-10-31)
Fixed with tests (none device-verified): iOS captions refuse a language without an on-device model
(`PromptlyMedia.supportsOnDeviceSpeech`, new native function) instead of letting Apple's recognizer
silently use its servers; a recovered video-only take (Voice Follow killed before its audio merge) is
flagged "saved without sound"; the diagnostics sanitizer strips quoted names, `file:/` URIs, bracketed
and spaced paths and bare media/JSON file names; one caption run and one record screen per double tap;
Cancel works during the permission prompt; a cancel is no longer logged as a failure.
Voice Follow audio (separate-audio takes) is now written next to the take as `take_X_audio_N.wav`
(2026-11-01), so a force-closed take keeps its sound on disk; the recovered take is flagged and the
WAVs stay with it (2026-11-21: each segment's start is kept in `take_X_audio.json` while recording and by finalize when
the merge fails; the take screen offers **Restore sound**, which merges on request — not automatically at
launch — and removes the original, WAVs and timing file only once the merged file is in place). Open: Android audio extraction: Cancel now returns at once and the
late WAV is deleted (the native decode itself still runs to its end);
caption timing with per-utterance timestamps needs a long-take device test (Android 14, iOS 18); Voice
Follow on iOS always asks for on-device recognition (`wantsOnDeviceRecognition`, `src/services/speechEngine.ts`),
but expo-speech-recognition applies it only when the recognizer for the chosen language supports it, so
a language without an on-device model may still use Apple's servers (documented in the privacy drafts); on Android
13+ it asks only when the take's speech language has an installed offline model (`getSupportedLocales().installedLocales`),
since forcing the on-device recognizer without one failed every session; otherwise the system recognizer may run online,
as the privacy copy says; before Android 13 (the library cannot list installed languages there, and the request only
prefers offline) it always asks when the phone has an on-device recognizer, and a list query that times out (1.5 s) is
not repeated for the app session, so later takes start at once (Jest only, not tested on a device); duplicate recovery: recovery re-reads the DB right before registering, and since B78 migration 6
merges duplicate rows (rows only, never files) and adds a UNIQUE index on `recordings.file_name`
(`src/storage/migrations.ts`);
repeated "Copy report" is announced again (fixed 2026-11-01).

## Store readiness + quality pass (2026-11-28 → 2026-12-02)
Plans and results (later plans: `docs/plans/2026-12-05-night.md` and on; backlog
`docs/launch/autonomous-backlog-2026-12-13.md`): `docs/plans/2026-11-28-store-readiness.md`, `2026-11-30-quality-and-play.md`,
`2026-12-02-12h.md`; founder reports in `docs/launch/report-*.md`. Open decisions:
`docs/launch/submission-open-items.md`. Summary of state in `QUALITY_CHECKLIST.md`.

## Blockers
- No macOS/Xcode and no Android SDK in this container → native builds, emulator and simulator runs happen in GitHub Actions instead; device tests need the founder's phones.
- Store/developer accounts, RevenueCat project, Anthropic key: founder-owned.

## Candidate P1 work suggested by research (needs founder prioritization)
- "Take mode": record line by line with auto-advance and stitching (backlog F19).
- Segmented recording for crash safety: research note `docs/architecture/segmented-recording.md`
  (B120); implementing it is a founder-prioritized scope change (F19).
- Microphone pre-flight check: done (mic check sheet on the setup screen, QUALITY_CHECKLIST "Mic check
  on setup screen"); real meter levels not checked on a device.
