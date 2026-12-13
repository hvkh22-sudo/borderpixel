# Six launch decisions — recommendations and working defaults (2026-12-06)

Each item: recommendation, the working default I am building against until the founder decides
(all reversible), and what it means for the launch. Facts come from the repo; nothing here is
device-tested.

## 1. Store order
- **Recommendation: TestFlight and an Android test build in parallel, but iOS first for
  the public launch.**
- **Why:**
  - Android can be tested on a real phone today with no accounts: CI already builds a signed test
    APK (artifact `promptly-android-test-apk`, install steps in `docs/testing/founder-checklist-he.md` §0).
  - iOS needs the founder's Apple setup (secrets, one-time `eas credentials`) before anyone can
    install it.
  - The audience is mostly iPhone (founder), so the public launch order stays iOS → Android.
  - Device evidence from either platform de-risks shared code (teleprompter, captions logic,
    storage), so the first real-phone test should not wait for Apple.
- **Working default:** the founder runs `docs/testing/device-smoke-25min-he.md` on an Android
  phone with the CI APK as soon as possible; TestFlight follows when the accounts are ready.
- **Launch impact:** no store submission until the smoke test passes on both platforms.

## 2. Minimum device test before an external beta
- **Recommendation:** `docs/testing/device-smoke-25min-he.md`, about 25 minutes. Must-pass steps
  are marked ⛔:
  1. the app opens;
  2. the script never appears in the video;
  3. sound is in sync;
  4. data survives a force-close.
  The full checklist (`founder-checklist-he.md`) follows, before a public launch.
- **Working default:** an external beta only after ⛔ items pass on one iPhone and one Android
  phone.

## 3. CI flakiness
- **Recommendation:** fix the causes, do not mute the flows.
- **Evidence so far:**
  - one real app crash on Android (native SIGSEGV on the main thread right after a relaunch);
  - the iOS system "Open in app?" dialog for deep links;
  - two single iOS timeouts with no diagnostics.
- **Status:** CI now prints the failed steps, failure screenshots, Android tombstones and iOS crash
  reports (commit 4e8ba06). The fixes are tracked in the night plan, and the outcome (solved or only
  reduced) is reported in the morning report.
- **Working default:** iOS flow 14 stays excluded on iOS (documented, it still gates on Android);
  everything else stays gating.

## 4. AI in v1 or 1.1
- **Recommendation: ship v1 without AI; add AI Script Studio in 1.1.**
- **Why:**
  - The core value (read while recording, captions, export) does not need it.
  - It adds cost, privacy disclosures, age-rating questions and a review surface.
  - It is the one feature that cannot be tested without paid spend.
  - The code is ready: every AI entry point is hidden when it is off, and the paywall and listing
    make no AI claims.
- **Before 1.1:**
  - set `INTEGRITY_MODE=enforce`;
  - restrict RevenueCat sandbox access;
  - decide how review/test builds get AI quota;
  - run a small paid eval (≤ $1.46 budgeted earlier; needs approval);
  - re-answer the privacy and age-rating forms.
- **Working default:** `AI_ENABLED=false`.
- **Decided 2026-12-13:** v1 ships without AI. The release profiles (`testflight`, `play`, `production`
  in `eas.json`) set no `EXPO_PUBLIC_AI_BASE_URL`, guarded by `scripts/__tests__/releaseProfiles.test.js`;
  the Worker stays `AI_ENABLED=false`. Caption burn-in is also off in those builds (captions leave the
  app as an SRT file).

## 5. iPad
- **Recommendation: iPhone-only for v1** (`ios.supportsTablet: false`). The founder decides; it is
  one line to flip.
- **Why:**
  - Tablet support means App Review tests on an iPad, the store needs 13" screenshots, and the
    camera/teleprompter layout on iPad has never been seen on a device.
  - iPads still run the iPhone version.
- **Against:** the iPad screenshots and the centered content column already exist, so if the
  founder can test one iPad session, keeping it costs little.
- **Working default:** unchanged in code (`supportsTablet: true`) until the founder answers,
  because changing it affects the bundle submitted to Apple.
- **Before submission:** either test on an iPad or set `supportsTablet: false`.
- **Decided 2026-12-13:** iPad is supported; `supportsTablet` stays `true` (`app.json:11`). The founder
  tests on an iPad before submission (`docs/testing/test-plan.md` IPAD-01 to IPAD-03), and the store
  needs the 13-inch iPad screenshots.

## 6. Pricing
- **Recommendation for launch:**
  - free tier as built at the time (a small number of free Voice Follow takes, core recording and
    captions free, no watermark; the number is now 10, see the decision below);
  - Pro monthly $6.99, annual $34.99, lifetime $59.99 (the proposal in
    `docs/business/pricing-model.md`);
  - no free trial at launch (the paywall shows no trial terms);
  - no AI credit pack while AI is off.
- **Why:** annual is the anchor at parity with the category leader. With AI off, lifetime costs
  nothing to serve, so it is safe at launch.
- **Kept separate:**
  - **The business decision** (price levels) is the founder's.
  - **Configuring the products** in App Store Connect / Play / RevenueCat happens only after it.
  - **The code** reads prices from the store and has no hardcoded amounts.
- **Re-check before deciding:** the competitor scan (`docs/research/2026-12-competitor-scan.md`)
  saw Teleprompter for Video's US annual at $29.99, below the proposed $34.99. Teleprompter.com puts
  voice scrolling on its free plan, with watermarked exports. Promptly is the reverse: no watermark,
  but a limited number of free Voice Follow takes (10 since 2026-12-13). Both points bear on the annual
  price and the free Voice Follow limit. These come from search snippets; the store pages could not be
  fetched.
- **Working default:** none configured.
- **Decided 2026-12-13 (free tier only):** Voice Follow is free for 10 takes and then Pro
  (`LIMITS.freeVoiceFollowSessions` in `src/features/monetization/entitlements.ts:105`); every other
  feature, caption styles and word highlight included, is free. No watermark. **Price levels are still
  the founder's open decision**, and no products are configured yet.
