# Architecture overview

Refreshed 2026-12-13 (B91) against `src/`. Each feature folder holds pure logic with tests in
`__tests__/`; React components there are the feature's own widgets.

```
src/app (Expo Router screens; +not-found.tsx for unknown deep links)
   │ uses
   ▼
src/features ── domain logic (pure, unit-tested) and feature widgets
   voice-follow/  text.ts, aligner.ts, voiceFollowController.ts, useVoiceFollow.ts (React binding), benchmark/
   teleprompter/  scrollModel.ts (geometry, render chunks), Teleprompter.tsx + ScriptChunk.tsx (Reanimated
                  renderer), marks.ts (pause / stress marks), remoteKeys.ts (Bluetooth remote, keyboard),
                  speakingRate.ts (learned WPM), textDirection.ts (script direction)
   recording/     recordingMachine.ts (state machine), recordingSession.ts + useRecordingSession.ts,
                  finalizeTake.ts, audioTiming.ts, orphanRecovery.ts, presets.ts, safeZones.ts +
                  SafeZoneGuide.tsx, micCheck.ts + MicCheckSheet.tsx, TakeReview.tsx (best take, note)
   captions/      captions.ts (segment, correct, edit, SRT), longTake.ts (chunked long takes),
                  captionStyles.ts, burnIn.ts, CaptionPreview.tsx, CaptionStylePicker.tsx
   scripts/       templates.ts + templateLocales/ (7 languages), sample.ts, textImport.ts (.txt/.md),
                  fit.ts + FitMeter.tsx
   platform/      audioStrategy.ts (who owns the mic, D4), support.ts (per-device capability checks)
   onboarding/    firstRun.ts, FirstRunChecklist.tsx, FirstTakeTip.tsx
   diagnostics/   mediaSelfTest.ts, report.ts (copyable technical report), tapUnlock.ts (hidden menu)
   monetization/  entitlements.ts (access derivation, gates, paywall plan), reviewPrompt.ts
   ai-script-studio/ studio.ts (validation, version history, diff)
   settings/ speechLocales.ts · support/ supportEmail.ts
src/services ── platform adapters
   speechEngine.ts (expo-speech-recognition) · transcription.ts · purchases.ts (RevenueCat) · ai.ts
   (proxy client) · integrity.ts (App Attest / Play Integrity for the proxy) · files.ts (expo-file-system)
   · db.ts (expo-sqlite) · nativeMedia.ts (promptly-media) · mediaSelfTest.ts · micCheck.ts (expo-audio)
   · backupExport.ts / backupImport.ts / scriptFileImport.ts (expo-sharing, expo-document-picker)
   · storeReview.ts (expo-store-review) · deviceSupport.ts · diagnostics.ts, diagnosticsLog.ts (local
   log, no content), diagnosticsOverrides.ts (burn-in override dev/preview only; iOS VF audio override in every build, behind the 5-tap gesture; integrity-headers override only shown when AI is available) · analytics.ts + analyticsTransport.ts
   (typed allow-list; no provider configured) · config.ts (env + feature flags)
src/storage ── migrations + repositories over SqlExecutor (tested with node:sqlite)
src/utils ── shared pure helpers: graphemes.ts (grapheme boundaries for captions and script titles)
src/state ── zustand stores: settings (persisted), access, session, firstRun, speakingRate
src/hooks ── useAnnounce (screen reader), useAsyncData, useBootstrap, useDebouncedValue, useSingleFlight
src/components ── shared UI (Text, Button, Sheet, ListRow, Segmented, Stepper, LoadError, ...)
src/localization ── i18n.ts, en (source), he, es, pt, fr, de, ar; layoutDirection.ts (RTL)
modules/promptly-media ── local Expo module: Swift (AVFoundation) + Kotlin (Media3): burn-in,
   Android audio extract + mux, iOS muxAudio (separate-audio fallback), durations
server/ ── Cloudflare Worker AI proxy (Anthropic SDK, Durable Object counters); AI_ENABLED=false for launch
```

## Data flow: a take with Voice Follow
1. `voiceFollowAudioPlan` (`src/features/platform/audioStrategy.ts`) decides who owns the microphone (D4):
   - **Android: always `separate`.** The camera records video only; the recognizer owns the mic and
     persists WAV (`persist: true`); `finalizeTake` muxes it in with promptly-media.
   - **iOS `shared` (default):** the camera records audio and the recognizer shares the AVAudioSession.
   - **iOS `separate` (fallback):** set by `EXPO_PUBLIC_IOS_VF_AUDIO=separate` or the Diagnostics
     override (every build, behind the hidden 5-tap Diagnostics gesture); same path as Android, muxed by promptly-media's `muxAudio`.
     Without the native module it falls back to `shared`, so a take never ends up silent.
   Which iOS mode works on real iPhones is device check VF-01 (not done; `QUALITY_CHECKLIST.md`).
2. `record/[id]` creates a VisionCamera `Recorder` with audio on or off per the plan.
3. After `RECORDING_STARTED`, `useVoiceFollow.start` starts the recognizer. On iOS it asks for
   on-device recognition; captions always require it.
4. Recognizer partials → `VoiceFollowController.handleResult` → `ScriptAligner.update` → snapshot
   (`charOffset`) → `Teleprompter` animates to the line on the UI thread.
5. Stop → recorder file → `finalizeTake`: copy into documents, mux (separate audio), DB row. Files
   left by a crash are re-registered at the next start (`orphanRecovery.ts`), never deleted.

## Threading / performance
- Scroll position is a Reanimated shared value; timed mode uses `useFrameCallback`; Voice Follow uses
  `withTiming`. React re-renders only on discrete changes (highlight offset), throttled by the
  controller's snapshot de-duplication.
- Alignment cost is bounded by window size (≈ 8 × 120 cells per update).

## Feature flags (`src/services/config.ts`)
`voiceFollow`, `captions`, `aiStudio` (on unless set to `off`) and `burnIn` (off unless
`EXPO_PUBLIC_FLAG_BURN_IN=on`). The store profiles in `eas.json` (`production`, `testflight`, `play`)
set nothing, so 1.0 ships burn-in off; `development` and `preview` turn it on. AI Script Studio also
needs `EXPO_PUBLIC_AI_BASE_URL`, which the store profiles do not set (`aiAvailable()` in
`src/services/ai.ts`), so the 1.0 build shows no AI entry point (flow 10 checks it in CI).
`scripts/storeClaims.js` keeps the store texts in step with these flags.

## Security
No secrets in the app (only public RevenueCat SDK keys). AI provider key + RevenueCat secret only on
the Worker. Scripts are sent only on explicit AI actions; logs contain no content.
