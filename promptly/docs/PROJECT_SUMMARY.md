# Promptly — project summary for a second opinion (2026-12-05, updated 2026-12-10)

Written for an outside reviewer (e.g. another coding agent) who has not seen the history. Everything
here can be checked in the repository `hvkh22-sudo/borderpixel`, branch `claude/youthful-volta-vdsr0x`
(app in `promptly/`, AI proxy in `promptly/server/`, CI in `.github/workflows/`).

**The single most important fact: nothing has ever run on a real phone.** All verification is unit
tests, render tests, CI builds, and Maestro flows on the Android emulator and the iOS Simulator
(which has no camera). Camera, microphone, Voice Follow, captions on real speech, export, purchases
and iPad are unverified.

**Resume point (2026-12-07 morning).**
- **Last work:** second night (founder-approved list); plan and tally in
  `docs/plans/2026-12-06-night.md`, Hebrew report `docs/launch/report-2026-12-07-he.md`.
  Added: 45 tests (start-up, purchases, schema upgrades, fast-check properties); fixed same-start
  caption overlap (`fixOverlaps`); paywall annual saving + monthly equivalent from store prices;
  purchase funnel events (no analytics provider connected); Ionicons-only import (fonts 4.1 MB →
  504 KB); server audit fix; rename checklist; ranked revenue levers
  (`docs/business/revenue-levers-2026-12-07.md`).
- **CI record:** Android crash fix (`plugins/withGwpAsanOff.js`, GWP-ASan backtrace walk on the
  Hermes stack, facebook/hermes issue 1873) has 5 consecutive green full runs (47628468734,
  47636549240, 47643877560, 47705285190, 47707195044 — the last on all of the second night's
  code), no crash lines; emulator only, phones not tested.
- **iOS "tap accepted, nothing happens"** (flows 01/02/10/12): not reproduced by the tap probe
  (`.maestro/diag/ios-tap-probe.yaml`, workflow `promptly-ios-stress`, not gating): 0 lost in 120 over runs
  47709848219 and 47716818243 (6 core suites, 48/48). Cause unknown; leading hypothesis is Maestro tapping before the UI is ready
  (unproven). Do not add retries.
- **Next, in order:**
  1. The founder's first device test, on Android with the CI APK, following
     `docs/testing/device-smoke-25min-he.md` (now also checks the Home icons). Triage first.
  2. Apple account setup (founder), then TestFlight.
  3. Founder decisions: name, prices + yearly trial, analytics provider, support email (the default
     is a personal address), public vs private repo, iPad, AI timing.
  4. After the first device test: Expo 58 patch update (`docs/security/dependency-audit.md`).

---

## 1. Product
- **What:** a teleprompter + video app for short-form creators (TikTok / Reels / Shorts / YouTube).
  The script scrolls right under the front camera while you record; the text never appears in the
  video. "Promptly" is a working name, not final.
- **Fixed founder decisions:**
  1. Audience: people talking to their phone camera.
  2. Three strategic capabilities: Voice Follow (script follows your speech), automatic captions,
     AI Script Studio.
  3. Business model: free tier + monthly + annual + lifetime; no unlimited cloud AI on lifetime.
  4. iOS and Android from the start, each tested on its own.
  5. Focused, polished v1; not a video editor.
- **Languages:** English and Hebrew UI (full RTL). Founder is Hebrew-speaking.
- **Spec:** `docs/product/prd.md`. Pricing analysis: `docs/business/`. Prices are not decided.

## 2. Tech stack and architecture
- Expo SDK 58, React Native 0.88, TypeScript, Expo Router. Version 1.0.0.
- **Camera:** react-native-vision-camera v5.
- **Speech:** expo-speech-recognition, used for live Voice Follow and for caption transcription of a
  finished take. Captions are required to use on-device recognition.
- **Storage:** SQLite (expo-sqlite) behind repositories in `src/storage`; recordings in the documents
  directory, exports in cache.
- **Purchases:** RevenueCat (`react-native-purchases`).
- **Native module:** `modules/promptly-media` (Swift + Kotlin). It handles:
  - caption burn-in;
  - Android audio extract and mux;
  - remote-key capture;
  - video info.
- **AI:** Cloudflare Worker proxy in `server/` (Anthropic SDK). The provider key lives only in
  Worker secrets. It enforces quota and a daily budget, and checks device integrity (App Attest /
  Play Integrity) in `report` mode. **`AI_ENABLED` is false**: the first release ships with AI off,
  and every AI entry point is hidden when it is off.
- **Layout:** `src/app` holds screens only; logic lives in `src/features/*` (pure, unit-tested);
  platform wrappers live in `src/services/*`.
- **Audio paths for Voice Follow:**
  - Android: the camera records video only; the recognizer owns the mic and saves WAV files;
    `finalizeTake` muxes them in afterwards.
  - iOS: the camera records audio, and the recognizer shares the audio session. An alternative
    "separate" mode works like Android.
- More: `docs/architecture/*.md`, `CLAUDE.md`, `AGENTS.md`.

## 3. What is built (all implemented; none device-verified)
- **Scripts:**
  - library, editor with autosave, undo/redo, search, favorites, folders and soft delete;
  - version history;
  - backup export and import (JSON, Settings › Privacy & data);
  - new script from a .txt/.md file or from 8 templates (EN/HE) with [blanks];
  - a fit meter (15/30/60/90 s) and a blank counter in the editor;
  - reading marks: `//` pause and `*word*` emphasis, styled in the prompter.
- **Teleprompter:**
  - Manual, Timed and Voice Follow modes;
  - display settings (font size, width, reading line, mirror, contrast);
  - learned speaking rate;
  - recording presets (vertical, YouTube 16:9, 60 fps);
  - Bluetooth or keyboard remote.
- **Recording:**
  - state machine with countdown, timer and camera flip;
  - interruptions and low-storage handling;
  - recovery of takes left behind when the app was killed;
  - mic check before recording;
  - "Restore sound" for takes saved without audio.
  - Bluetooth headphones hint before a Voice Follow take; optional platform safe-zone guide;
  - best take + a private note per take; record shortcut on the Home script card.
- **Captions:**
  - on-device transcription, with long takes handled in chunks on Android;
  - correction against the script's spelling (made scalable on 02.12: a two-hour take takes 1.3 s
    in Node);
  - editor (split, merge, retime, shift);
  - five styles, word highlight (Pro), SRT export and burn-in.
- **Export:** save to Photos/Gallery, share, captioned copy.
- **Monetization:**
  - paywall with plan-specific legal text, restore, and a subscription screen;
  - free tier with Voice Follow trial takes.
  - one calm upgrade note after the first export (free users), a rare store rating prompt
    (from the 3rd export), and an analytics transport that stays off until a provider is approved.
- **Languages:** English and Hebrew; Spanish, Brazilian Portuguese, French, German and Arabic as
  machine-translated drafts awaiting native review.
- **First-run guidance**, help/FAQ, privacy screen, "Delete all my data", and a hidden diagnostics
  screen.
- **Accessibility:**
  - roles and labels on all controls (audited by render tests), Dynamic Type limits, contrast tokens;
  - a centered content column on iPad and in landscape.
- **AI Script Studio:** generate and edit tools with version history. It is hidden while AI is off;
  only version history shows.

## 4. Verification state
- **Unit and render tests:** 629 app tests and 73 server tests (Jest, Vitest), plus typecheck,
  lint, `expo export` for iOS and Android, and `wrangler deploy --dry-run`.
- **CI (`promptly-ci`):**
  - JS checks;
  - Android release APK build plus Maestro on an API 34 emulator;
  - iOS unsigned simulator build plus Maestro on the Simulator;
  - Hebrew, dark-mode and large-text screenshot tours (non-gating).
  - Camera flows (03 record, 04 captions, 05 export) run only on Android, and are non-gating:
    the emulator camera is virtual.
- **Core E2E flows:**

  | Flow | Covers |
  |---|---|
  | 01 | first run |
  | 02 | scripts and folders |
  | 06 | paywall |
  | 09 | settings and privacy |
  | 10 | AI entry points hidden |
  | 12 | help |
  | 13 | takes list and setup |
  | 14 | stale deep links |
  | 15 | a setting survives a restart |

- **Latest CI (commit 1ae9591, 02.12) is not green.** JS and both builds pass. Android: 8/9 (flow 15
  failed waiting for the app after relaunch). iOS: 7/8 (flow 01 timed out waiting for Home). The
  previous runs failed on other flows (02, 14), so failures move between runs. The common pattern is
  **launch or relaunch timing on CI emulators and simulators**, not a specific feature. Flow 14 is
  now excluded on iOS (tag `ios-flaky`) after failing 3 of 4 runs around the system "Open in app?"
  dialog.
- **Independent reviews done (findings fixed, with tests):**
  - code review of the recording → export path;
  - two edge-case audits (permissions, offline, full disk, deleted items, deep links);
  - two security reviews (app + server);
  - English and Hebrew copy reviews;
  - native-module reviews.

  History: `DEVELOPMENT_PLAN.md`, `QUALITY_CHECKLIST.md`.

### Night of 2026-12-09/10 (see `docs/plans/2026-12-09-night.md`)
- Goal: a build on the founder's phone. TestFlight and Play workflows start from a request file and
  stop at a read-only secrets check; all secrets are still missing, so no build has been uploaded.
- Security review of the last two nights (`docs/security/review-2026-12-09.md`): build download links
  hidden in public logs, uploads by build id, workflow inputs checked, all Actions pinned to SHAs,
  server AI gate (refuses AI unless integrity is enforced), backup import capped at 50 MiB, native
  mux refuses to write into the recordings folder. All with tests.
- Paywall Restore without purchases set up now says "unavailable". Open-source licenses screen.
- Store-claim check covers the landing pages: 7 burn-in / AI wording conflicts for the founder.
- New E2E: flow 18 (best take after a relaunch) and Hebrew core flows, both non-gating.
- 987 app tests, 77 server tests. Code review: 7 findings fixed (one could overwrite a script). Docs: first iPhone test guide, APK install steps, CHANGELOG,
  release-day runbook, support replies, RevenueCat setup, crash-reporting proposal (not installed).

### Night of 2026-12-08/09 (see `docs/plans/2026-12-08-night.md`)
- 40-item night plan approved by the founder; status per item in the plan doc.
- **Media self-test** (Diagnostics, and CI flow 16) runs the real burn-in and audio merge on a
  bundled 2 s clip. First Android emulator run: audio timing within 10 ms, old audio removed; one
  failure was a bug in the check (double rotation swap), fixed, and the host check now decodes a
  frame to confirm the shown size. Emulator only, not a phone. On the iOS Simulator the burn-in
  crashes inside Apple's software renderer (not our code, per the parsed crash report); it is
  skipped there and the mux is still checked. Burn-in on a real iPhone is not tested yet.
- Mutation testing on six logic modules (1,117 mutants): one Markdown import bug fixed, tests added.
- iPad: sheets were too short to show their buttons; they now open at 90 % on iPad.
- 858 app tests (Jest), property tests for the recording machine and repository sequences, a
  Voice Follow benchmark (80 scripts × 11 conditions), a bundle size budget in CI.
- Proposals awaiting the founder: price scenarios, name candidates (not a trademark check),
  analytics provider (PostHog EU proposed, nothing enabled), legal text updates for a lawyer,
  localized store listings, beta kit, launch plan, 30 marketing scripts.

### Night of 2026-12-05/06 (see `docs/plans/2026-12-05-night.md`)
- **E2E failures are not only flakiness.** One Android run logged a native crash (SIGSEGV, main
  thread) right after the app was relaunched. The app's own native code is Kotlin and Swift only, so
  the crash is in a library or the emulator's GPU stack. CI now prints, for every failed flow:
  - its last Maestro commands;
  - its failure screenshot;
  - Android tombstones;
  - iOS crash reports.
  The causes are being established from that output.
- **Core-journey audit, 8 defects fixed with tests:**
  - Back during the countdown started the take;
  - double taps created duplicate scripts and screens;
  - unsaved captions were lost when the OS closed the app in the background;
  - Restore sound could never be retried after an interruption, and created a duplicate take;
  - an empty script could be recorded;
  - Retake stacked duplicate setup screens;
  - restore busy state could stay stuck;
  - Home showed nothing on a read error.
- **UX from real renders:** the empty Home was simplified, a Hebrew label fixed, and the paywall
  made readable at large text.
- **Device testing can start on Android without accounts.** CI builds a signed test APK
  (`promptly-android-test-apk`). The 25-minute script is `docs/testing/device-smoke-25min-he.md`.
- **Decisions:** recommendations and working defaults for the six questions in
  `docs/launch/decisions-2026-12-06.md`. **Competitor scan:** `docs/research/2026-12-competitor-scan.md`.

## 5. Store readiness
**App Store (iOS):**
- Done:
  - listing text EN + HE, with limit tests (`store/metadata`);
  - App Review notes (`docs/launch/app-review-notes.md`);
  - privacy manifest, app privacy answers and age-rating draft;
  - icon and splash;
  - screenshots generated in CI (6.9" iPhone EN/HE, 13" iPad EN);
  - TestFlight "What to Test" text;
  - manual TestFlight workflow (`.github/workflows/promptly-testflight.yml`, EAS Build + Submit
    with an App Store Connect API key) and a Hebrew guide (`docs/testing/ios-testflight-he.md`).
- Never run: the workflow needs the founder's secrets and a one-time interactive
  `eas credentials` step.

**Google Play:**
- Done:
  - listing text EN + HE (`store/play`), with limit tests;
  - feature graphic (1024×500);
  - phone screenshots EN + HE at 1080×2160 from the emulator;
  - Data safety draft;
  - target SDK 36; permissions checked;
  - manual `promptly-play` workflow (AAB build; upload to internal testing as a draft) and a Hebrew
    guide (`docs/testing/android-play-he.md`).
- Never run. Google requires the first upload to be done by hand.

**Open items:** `docs/launch/submission-open-items.md`.

## 6. Security (summary)
- **Secrets:** none in the app bundle or the repo. The provider key is a Worker secret.
  The release workflows run with `contents: read`.
- **Server protections:**
  - per-user quota and global daily budget, with a worst-case reservation per request;
  - sandbox purchases give no paid AI allowance;
  - a timeout keeps the user's charge (the bill is unknown);
  - creator text is wrapped in data tags, with look-alike-tag neutralizing;
  - bounded cache pruning;
  - integrity checks (`INTEGRITY_MODE=report`; `PAID_REQUIRES_INTEGRITY` off).
- **Before AI is turned on:**
  - restrict RevenueCat sandbox access;
  - decide how review/test builds get Pro AI quota (sandbox buyers are Pro in the app but free on
    the server);
  - move integrity to `enforce`.

## 7. Blocked on the founder (accounts, money, decisions)
1. **GitHub secrets** (Expo token, App Store Connect API key, team id), the **bundle id**, and the
   one-time **`eas credentials`** step.
2. **App Store Connect:** create the app. **RevenueCat:** create the products and the subscription
   group.
3. **Play Console** account (one-time registration fee), the app, and the package name.
4. **Decisions:**
   - final name;
   - prices;
   - iPad support (yes/no);
   - legal page wording;
   - support email;
   - age-rating answers;
   - headline wording ("Never lose your place" is an absolute promise);
   - "Photos" vs "Gallery" on Android.
5. **Device testing** via TestFlight (`docs/testing/founder-checklist-he.md`). This is the real gate.
6. **Live legal pages:** check that GitHub Pages actually serves them. They could not be reached
   from the build environment.

## 8. Known risks and open questions
- **Device behavior unknown:**
  - Voice Follow accuracy and latency;
  - iOS shared audio session versus camera audio;
  - Android A/V sync after mux;
  - burn-in output quality;
  - performance on mid-range Android;
  - the overlay staying out of the recording.
- **CI E2E flakiness on launch/relaunch.** It costs a lot of re-runs; worth a structural fix
  (launch helper, waits, emulator settings) instead of more per-flow patches.
- **Backup import has no UI.** It needs a new dependency (document picker), which needs approval.
- **AI off for launch:** the paywall and listing make no AI claims. Turning AI on later means
  re-answering the privacy and age-rating forms.
- The iOS release build has a diagnostics screen behind a 5-tap unlock on the version label, and
  some of its text is Android-specific.

## 9. Questions worth a second opinion
1. **Ship order:** TestFlight first (founder's preference, audience mostly iPhone), then Play
   internal testing — or both at once?
2. **Minimum device test pass** before an external beta: which scenarios from
   `docs/testing/founder-checklist-he.md` are must-pass?
3. **CI flakiness:** fix the launch helper, cut the iOS E2E set down to a stable core, or accept
   non-gating iOS E2E?
4. **v1 scope:** ship without AI (current plan) and add AI Script Studio in 1.1, or enable it at
   launch?
5. **iPad:** keep it (more screenshots and review surface) or go iPhone-only for v1?
6. **Pricing:** structure and levels (see `docs/business/pricing-model.md`); lifetime price versus
   the cost of AI credits.

## 10. Where things are
| Topic | Path |
|---|---|
| Rules for agents | `CLAUDE.md`, `AGENTS.md` |
| Status and history | `DEVELOPMENT_PLAN.md`, `QUALITY_CHECKLIST.md`, `docs/plans/` |
| Architecture | `docs/architecture/` |
| Launch and compliance | `docs/launch/` (privacy, data safety, review notes, open items, Hebrew reports) |
| Testing guides | `docs/testing/` |
| Store assets | `store/` |
| E2E | `.maestro/` (README lists flows) |
| CI and release | `.github/workflows/` (`promptly-ci`, `promptly-store-screenshots`, `promptly-testflight`, `promptly-play`, `promptly-stress`) |

## 11. Working rules in force
- **Approval needed before:**
  - spend, including turning AI on;
  - final name and prices;
  - new data processors;
  - scope changes;
  - store submission;
  - production credentials;
  - legal representations;
  - destructive git.
- **Claims:** never claim device behavior that was not tested on a device.
- **Strings:** all UI strings go through `t()` (`src/localization/en.ts`, `he.ts`).
- **Analytics:** never contains script text, transcripts, audio, video or personal data.
- **Recordings:** never delete user recordings automatically.
- **Generated folders:** do not edit `ios/` or `android/`; use config plugins.
