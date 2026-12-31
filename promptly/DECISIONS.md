# Decisions log

## Founder decisions (fixed, 2026-10-20)
F1 audience: talking-head creators · F2 AI pillars: Voice Follow, captions, Script Studio ·
F3 free + monthly + annual + lifetime · F4 iOS + Android from day one · F5 focused v1.

## Technical decisions

### D1 — React Native + Expo SDK 58 (dev builds) with native modules where needed
- Chosen over fully native (2× code for a solo team) and Flutter (camera/speech plugins for this
  workflow are less mature; RevenueCat/Expo ecosystem fits better).
- Constraint accepted: New Architecture mandatory; no Expo Go.
- Evidence: docs/architecture/technical-feasibility.md §1.

### D2 — Camera: react-native-vision-camera 5.2.3 (not expo-camera)
- Needs control over audio enable/disable per take (Android Voice Follow), resolution targets, fps
  constraints, interruption callbacks. Do not install expo-camera alongside (CameraX version clash risk).
- Risk: v5 Android uses a CameraX alpha. Mitigation: device matrix before beta.

### D3 — Overlay separation by architecture
- The prompter is a normal RN view above the preview; recording comes from the capture pipeline
  (AVCaptureMovieFileOutput / CameraX Recorder). No screen capture anywhere. Needs device proof (REC-02).

### D4 — Microphone ownership for Voice Follow
- iOS: VisionCamera records audio; recognizer runs on the shared AVAudioSession
  (playAndRecord + mixWithOthers + videoRecording mode). Fallback if PoC fails: Swift module that feeds
  the capture session's sample buffers to SFSpeechAudioBufferRecognitionRequest / SpeechAnalyzer.
- Android 13+: VisionCamera `enableAudio:false`; expo-speech-recognition owns the mic
  (`continuous`, `recordingOptions.persist`); WAV segments muxed into the video with Media3.
  Avoids Android's concurrent-capture silencing. Android ≤12: Voice Follow unavailable (Timed/Manual).
- Rejected: a second independent mic capture next to the camera recorder (destabilizes recording).
- Note (2026-10-21, before the first device test): the **iOS separate-audio option** is implemented as
  the first, cheap fallback — the Android design on iOS. `config.iosVoiceFollowAudio`
  (`EXPO_PUBLIC_IOS_VF_AUDIO`, default `shared`) selects it, overridable per device from the hidden
  diagnostics screen; the record flow uses `separateAudio = voice && (android || (ios && strategy ===
  'separate'))` (`src/features/platform/audioStrategy.ts`; without the promptly-media module iOS stays
  on `shared` so a take is never silent). The camera then records video only, expo-speech-recognition
  owns the mic with `persist: true` (44.1/48 kHz float32 WAV), and `finalizeTake` muxes with Swift
  `PromptlyMedia.muxAudio` (AVMutableComposition + AVAssetExportSession). Preset:
  `AVAssetExportPresetHighestQuality` → .mp4 with AAC, because MP4 cannot carry LPCM (Passthrough
  fails) and AppleM4A drops video; cost is a video re-encode (time + slight generation loss).
  If export time is too high on device, replace with AVAssetReader/Writer (video passthrough + AAC).
  The buffer-sharing Swift module above remains the long-term fallback. Never compiled; untested on
  a device (VF-01 / VF-01b).

### D5 — Alignment algorithm: local fuzzy alignment over a sliding window
- Smith–Waterman on the last 8 spoken words vs. ~120 script words around the cursor, fuzzy word match
  (edit distance). Large jumps/back moves require confirmation on two consecutive updates.
- Rejected: plain "find last word" matching (erratic on repeated words), ML models (unnecessary).
- Measured in CI: ~2 ms per update on a 4,600-word script (Node, CI hardware; device TBD).

### D6 — Captions: on-device transcription + script-aware correction
- iOS reads the movie file directly; Android decodes audio to WAV (promptly-media) first.
- Recognized words are aligned to the script (Needleman–Wunsch) to fix spelling; ad-libs are kept.
- Export: SRT + burn-in via AVFoundation / Media3 (FFmpegKit retired; avoids GPL/LGPL concerns).

### D7 — Local-first storage
- SQLite (expo-sqlite) for scripts, versions, recording metadata, settings; video files in the
  documents directory. No account, no cloud sync in v1.

### D8 — AI proxy: Cloudflare Worker + Durable Objects, official Anthropic TypeScript SDK
- Smallest backend that gives atomic per-user counters, a global spend cap and secret isolation.
- Identity: RevenueCat anonymous app user ID; entitlement fetched server-side (secret key).
- Known gap: IDs can be minted freely → per-IP limit + daily budget now; App Attest / Play Integrity
  required before enabling free-tier AI in production.
- Model: `claude-opus-5-5` configured as default; **model choice is a founder cost decision**
  (see docs/business/ai-unit-economics.md — Haiku 5.5 is ~40× cheaper; quality eval pending).

### D9 — Monetization via RevenueCat
- One entitlement `pro`; lifetime is a non-consumable; credit packs consumable. Access is always derived
  from CustomerInfo (SDK caches it for offline). Paywall hides overlapping purchases.
- **What Pro gates (founder decision F7, 2026-12-13): only Voice Follow locks; everything else is free.**
  Voice Follow is free for 10 takes, then Pro. Caption styles and word highlighting moved to
  `FREE_FEATURES` in `entitlements.ts` (also for when burn-in returns); no PRO badge or paywall route
  for them, and the paywall and the export upgrade note sell only unlimited Voice Follow
  (`docs/business/pricing-model.md`).

### D10 — Removed nested git repo created by create-expo-app; app lives in `promptly/` of the
existing repository (which also hosts an unrelated BorderPixel static site, left untouched).

### D11 — Store builds ship burn-in OFF, no AI URL, no Diagnostics overrides (2026-12-13)
- The release profiles in `eas.json` are `testflight`, `play` (the ones the store workflows build) and
  `production`; none sets `EXPO_PUBLIC_FLAG_BURN_IN`, `EXPO_PUBLIC_AI_BASE_URL` or
  `EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES`. TestFlight testers test what ships.
  `scripts/__tests__/releaseProfiles.test.js` guards this.
- `development` and `preview` (internal) keep burn-in on and set `EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES=on`.
  Only then does the Diagnostics burn-in override show and take effect (`burnInOverrideAllowed()`).

### D12 — Founder copy and paywall decisions F5, F6, F11 (2026-12-23)
- **F5:** on a device where Voice Follow cannot run, the upgrade is not offered at all; a paywall
  opened anyway shows no plans and no purchase button. Restore and Manage stay reachable.
- **F6:** a free Voice Follow take is used when a take recorded with Voice Follow is saved, not when
  Voice Follow starts. The gate stays at start (free takes left, or Pro).
- **F11:** the welcome headline is "Speak naturally. Keep your place." (no absolute promise), with
  the equivalent in all 7 languages; Android says "Gallery" where iOS says "Photos".
Jest only; not checked on a device. The new wording in es, pt, fr, de, ar and he has not had a
native-speaker review (F15).

### D13 — Permanent app id `com.borderpixel.teleprompter` (2026-12-27)
- Approved by the founder for both stores: the iOS bundle identifier and the Android package (`app.json`).
  It carries no product name, so it did not depend on the name (chosen later the same day, D14). No store lets an app change it after the first
  upload.
- Guards: `testflightConfig.js`, `playConfig.js` and `storePage.js` stop when the id of a release request is
  not, letter for letter, the one in `app.json`, and they no longer write an id into `app.json`.
  `testflightConfig.test.js` pins the value. `rename.js` keeps the id (`--id` exists only for the case that a
  store refuses it before the first upload).
- Android upgrade test: builds up to promptly-ci run 52144437606 carry the old placeholder id, which Android
  treats as a different app, so `PICK_AFTER_RUN` leaves them out (`promptly-ci.yml`, `promptly-upgrade.yml`).
  Until an older build with the new id exists the job says "Upgrade path not run". A later id change must
  fail that gate: it would cut users off from their recordings and from updates.
- Not part of this decision: nothing was uploaded, no app record was created, and the id is not registered
  with Apple or Google yet. Apple confirms that the id is free only at the first signing run.
- Tested locally: Jest, typecheck, server tests, `expo prebuild` for both platforms in a throwaway copy (the
  id is in the Xcode project and in `build.gradle`), and a rename rehearsal that kept the id. Not on a device.

### D14 — The app is named Verbelo (2026-12-27)
- Founder decision. `scripts/rename.js --name Verbelo --scheme verbelo` applied it in 136 files: the visible
  name in seven languages, the iOS permission texts, the store texts, the site pages, the deep-link scheme
  (`verbelo://`) and the Xcode project name used by CI. The feature graphic and the social image were redrawn.
- Unchanged on purpose: the app id (D13), the EAS slug `promptly` (it counts the build numbers), the folder
  and workflow names, `promptly.db`, the backup format id and the RevenueCat product ids
  (`promptly_pro_monthly`, `promptly_pro_annual`, `promptly_lifetime`).
- Not a trademark clearance: the name check was a web and store search with a medium risk rating. The founder
  searches both stores on a phone before the name goes into App Store Connect.
- Still to do: the store screenshots need a fresh run with the name; the public pages on `main` still show
  "Promptly" until the founder approves another push there; the name is set by hand in App Store Connect,
  RevenueCat and Play Console.

### D15 — Protective choices before the first submission (2026-12-30)
The founder has no lawyer for now and asked for "what you understand best, while protecting me" on the open
decisions. Research and judgement, not legal advice.
- **Age range request in 1.0.0, not in 1.0.1.** California AB 1043 applies from 2027-01-01, before the app can
  be released. iOS says whether the user is covered; the answer is not stored, logged or sent
  (`docs/launch/age-signal.md`). Needs one manual step in the Apple Developer portal before the first signing.
- **Declare Device ID** in App Privacy and in the manifest: the RevenueCat SDK sends the IDFV
  (`docs/launch/app-privacy-ios.md`, note D).
- **Prices: $6.99 / $34.99 / $59.99**, no trial. Yearly equals the closest competitor. The founder types them
  in App Store Connect and can change them there.
- **Age rating:** the drafted answers stand (`docs/launch/age-rating.md`), expected 4+.
- **Terms, privacy and support pages rewritten on the work branch:** no open-ended lifetime promise, a cap on
  liability, Israeli law without taking consumer rights away, consent of people being recorded, no copy of
  recordings on our side, who the controller is, legal bases. On the public site since 2026-12-30
  (`d05790b`, founder approved).

### D16 — The app is renamed Camfident (2026-12-31)
- Founder decision (cam + confident); it replaces Verbelo (D14). Nothing had been registered with Apple or
  Google under the old name. Applied to the visible name in seven languages, the iOS permission texts, the
  store texts, the site pages on the work branch, the deep-link scheme (`camfident://`), the backup file name
  and the Xcode project name used by CI. The feature graphic and the social image were redrawn.
- Unchanged, as in D14: the app id (D13), the EAS slug, folder and workflow names, `promptly.db`, the backup
  format id and the RevenueCat product ids. Name to type at Apple: `Camfident Teleprompter`.
- Not a trademark clearance: a web search found no app with this exact name. The founder accepted the known
  similarity to ConfiCam, a teleprompter app on the App Store. Also found: Confident Creator (teleprompter,
  Google Play), a course named Camfidence, and Camfident Co. (cosmetics, same name). No trademark register
  was searched; the founder checks them before the name goes into App Store Connect.
- Still to do: the public pages on `main` say "Verbelo" until the founder approves a push; the store
  screenshots need a fresh run.

## Business decisions pending founder approval
- AI model and allowances; enabling billable AI.
- Analytics provider (none wired; events go to a no-op sink in release).
