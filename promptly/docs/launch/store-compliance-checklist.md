# Store compliance checklist (iOS + Android): DRAFT

> Prepared 2026-10-20 from the code at that date. **DONE** means it is present in code or docs and was
> checked by reading them, *not* tested on a device. **GAP** means work is needed before submission.
> **DECISION** means a founder or legal call is needed. **VERIFY** means it is probably fine but must be checked on
> a real build. Store submission itself needs founder approval (CLAUDE.md).
> Companion docs: `app-privacy-ios.md`, `data-safety-android.md`.
>
> **Refreshed 2026-12-13** against commit 1285a12 (the launch decisions of 2026-12-13: AI and burn-in off
> in the release builds, only Voice Follow is Pro after 10 free takes, iPad supported, backups kept on and
> disclosed, the founder's support address). Every DONE row cites the file and line it was checked
> against; line numbers are those of that commit and drift as the files change. Rows about AI (B2-B4,
> C2-C3, D1-D4) apply only when AI is turned on, which v1 does not do.

## A. Paywall review: `src/app/paywall.tsx` + `src/localization/en.ts` (`paywall.*`)

Requirements checked against these:
- Apple Guideline 3.1.2(c): describe what the user gets for the price, and meet Schedule 2 of the DPLA.
- Apple "Auto-renewable subscriptions" page: the sign-up screen must show the subscription name and duration, what it provides, the **full renewal price clearly and prominently**, and restore. App and metadata must link to Terms of Use and Privacy Policy. The **billed amount must be the most prominent price element**. For a trial, state its length and the price billed after it.
- Google Play subscriptions policy: clear offer terms (duration, price, content), how a trial converts and that users can cancel, and how to manage or cancel.

| # | Item | Status | Evidence / gap |
|---|---|---|---|
| A1 | Price per period shown for each plan | **DONE** | `paywall.perYear` "{price}/year", `paywall.perMonth` "{price}/month", `paywall.once` "{price} once" (`src/localization/en.ts:459-461`), filled from the store's localized `priceString` (`src/app/paywall.tsx:70,75,78`). The billed amount is the main price; the per-month line under the annual plan is smaller (`paywall.tsx:71`). |
| A2 | Subscription name and duration | **DONE (weak)** | Labels "Yearly" / "Monthly" / "Lifetime" (`en.ts:456-458`) under the title "Promptly Pro"; the selected plan's renewal sentence sits by the button (A4). Optional: "Pro Yearly: {price}/year, auto-renews" in each option. |
| A3 | What the user gets for the price, accurate per plan | **DONE (2026-12-13)** | The benefits list now shows only what works in this build and on this device: "Unlimited Voice Follow" only when `support.voiceFollow()` is ok, the AI line only when AI is available, with a Lifetime variant (`src/app/paywall.tsx:130-134`). `benefit4` ("Advanced display and recording options") is gone; only Voice Follow is Pro (`src/features/monetization/entitlements.ts:121-143`, F7), so there is nothing vague left to name. Note: on a device without Voice Follow and with AI off the list is empty; see `docs/testing/test-plan.md` PAY-03. |
| A4 | Auto-renew and cancellation terms | **DONE (2026-12-13)** | Platform-specific text for the selected plan, by the button (`src/app/paywall.tsx:82-88`): `paywall.legalSubIos` (charged to the Apple Account on confirmation, renews unless cancelled 24 h before the period ends, manage in App Store settings), `paywall.legalSubAndroid`, `paywall.legalLifetime` (one-time, nothing renews) (`en.ts:477-479`). Schedule 2 wording still to be confirmed by legal (F). |
| A5 | Free trial / intro offer terms | **GAP (conditional)** | The paywall ignores `product.introPrice` / `subscriptionOptions` (RevenueCat). If any trial or intro offer is set up in App Store Connect or Play (pricing-model open question 2), the paywall must show its length, the price after the trial, the date the charge happens, and that the user can cancel before it. The CTA should change from "Continue". **Until then: do not configure any intro offer in either store.** |
| A6 | CTA clarity | **DONE (2026-12-13)** | The button says "Subscribe" or "Buy Lifetime" for the selected plan, "Choose a plan" before one is chosen (`src/app/paywall.tsx:225`, `en.ts:468-470`). |
| A7 | Restore purchases | **DONE** | "Restore purchases" button (`src/app/paywall.tsx:227`) → `restore()` (`src/services/purchases.ts:94`), with found / not-found messages (`paywall.tsx:107-121`). |
| A8 | Terms of Use (EULA) and Privacy Policy links on the paywall | **DONE (2026-12-13), URL VERIFY** | The links always render: `config.termsUrl` / `config.privacyUrl` fall back to the hosted pages (`src/services/config.ts:38-39`, `src/app/paywall.tsx:232-233`). Custom Terms exist (`apps/promptly/terms/index.html`, dated December 13, 2026). **VERIFY:** GitHub Pages serves `apps/promptly/` only after the branch is merged to `main` (`submission-open-items.md`, "Verify"). Re-checked 2026-12-18: `main` is still at b4c5b02 and has no `apps/promptly/` (raw.githubusercontent.com returns 404 for `apps/promptly/privacy/index.html` on main), so the URLs are not served yet (LEGAL-PAGES-LIVE, a founder decision). |
| A9 | Close / dismiss | **DONE** | Close `IconButton` at the top (`src/app/paywall.tsx:139-140`). No forced paywall. |
| A10 | Avoid overlapping purchases (3.1.2(b)) | **DONE** | `paywallPlan()` (`src/features/monetization/entitlements.ts:153`) hides subscriptions for subscribers and shows `cancelSubAfterLifetime` before a Lifetime upgrade; Lifetime owners see `ownsLifetime` (`en.ts:484-485`). **VERIFY** that all subscriptions sit in one subscription group in App Store Connect. |
| A11 | Lifetime terms | **DONE (needs legal)** | With AI off the paywall shows `paywall.lifetimeNoteNoAi` "All Pro features. One payment, no renewal." (`src/app/paywall.tsx:212`, `en.ts:465`). The terms page states what Lifetime covers and that later cloud features are not included (`apps/promptly/terms/index.html:74`). |
| A12 | Annual "Best value" badge | **DONE** | `paywall.annualSave` / `annualSavePercent` badge (`src/app/paywall.tsx:72`, `en.ts:462-463`); the per-month line is smaller than the annual billed price. |
| A13 | Pending and failed purchase states | **DONE** | `paywall.pending`, `paywall.failed`, `paywall.unavailable` (`en.ts:474-476`), shown at `src/app/paywall.tsx:103-121,167-168`. |
| A14 | Manage / cancel subscription in app | **DONE** | `src/app/settings/subscription.tsx:27` → `Purchases.showManageSubscriptions()` (`src/services/purchases.ts:101`). Billing-issue notice at `subscription.tsx:25`. Satisfies Play's "disclose how to manage or cancel". |

## B. In-app purchases (3.1.1) and products

| # | Item | Status | Evidence / gap |
|---|---|---|---|
| B1 | All unlocks go through IAP | **DONE** | Entitlement comes only from RevenueCat CustomerInfo (`src/features/monetization/entitlements.ts:61` `deriveAccess`). No license keys. |
| B2 | AI credit pack product type is consistent | **GAP (AI-only; decision under F10)** | Still inconsistent on 2026-12-18: `pricing-model.md:44` says `promptly_ai_credits_100` is a **consumable** pack, `server/src/types.ts:26` says "non-consumable product purchases", and the server counts every non-refunded transaction in `non_subscriptions` (`server/src/entitlements.ts`). It matters only when AI is turned on (F10; `AI_ENABLED` is false and the app sells no pack, see B4). If consumable, 3.1.1 says *"credits … purchased via in-app purchase may not expire"*, and restore must work: with anonymous RevenueCat IDs a reinstall or new device gets a new ID, so credits survive only if restore re-attaches the receipt (consumables are not in the iOS receipt after they are finished). Decide with F10 and test. |
| B3 | Credit-pack quota math | **DONE (checked 2026-12-18)** | Fixed: `quotaFor()` now keeps packs in a separate one-time key `credits_total` (limit `creditPacks * creditPackSize`), used only after the plan's base allowance is spent and never re-granted monthly (`server/src/handler.ts:94-103`; `remainingFor` at :105-108; checked at 1ac6c46). |
| B4 | Credit pack purchase UI | **DECISION (F10); copy fixed** | No screen sells `PRODUCT_IDS.credits100` (`src/features/monetization/entitlements.ts:23`; no other reference under `src/app`). The paywall no longer promises purchasable credits: with AI off it shows `paywall.lifetimeNoteNoAi` ("All Pro features. One payment, no renewal.", `src/app/paywall.tsx:269`, `src/localization/en.ts:516`); with AI on, `lifetimeNote` names only the one-time lifetime grant (`en.ts:517`). Open: do not create the pack in App Store Connect / Play for v1 unless F10 adds a purchase flow. |
| B5 | Subscriptions work across the user's devices (3.1.2(a)) | **DONE (by restore)** | Anonymous IDs + Restore (`src/app/paywall.tsx:227`). Stated in the review notes and on the support pages ("How do I restore purchases?"). |
| B6 | Products configured, with localized names and descriptions, and review screenshot of the paywall | **GAP** | Store-side work. Prices still need founder approval (pricing-model.md). Texts: `store/in-app-purchases.md`. |
| B7 | Paid Apps Agreement, with tax and bank details, Active (do this first) | **GAP** | App Store Connect → Business. Until it is Active the products cannot be tested. |
| B8 | EU trader declaration (Digital Services Act) | **GAP (founder)** | A trader's declared address, phone and e-mail become public in the EU. Fallback: release without the EU countries. |
| B9 | App Store In-App Purchase key in RevenueCat | **GAP** | Users and Access → Integrations → In-App Purchase. It is not the App Store Connect API key. |

## C. Privacy (Apple 5.1.1 / 5.1.2, Play User Data policy)

| # | Item | Status | Evidence / gap |
|---|---|---|---|
| C1 | Privacy policy published at a public URL, in store metadata and in the app | **DONE in repo (2026-12-13), URL VERIFY** | The policy is `apps/promptly/privacy/index.html` (dated December 13, 2026); the app links it from Settings › Privacy and the paywall through `config.privacyUrl` (`src/services/config.ts:38`); paste-ready URL in `store/metadata/*/privacy_url.txt` and `store/play/privacy_policy_url.txt`. **VERIFY:** served only after the branch is merged to `main` (`submission-open-items.md`). `privacy-policy-draft.md` is the internal source text. Re-checked 2026-12-18: `main` is still at b4c5b02 and has no `apps/promptly/` (raw.githubusercontent.com returns 404 for `apps/promptly/privacy/index.html` on main), so the URLs are not served yet (LEGAL-PAGES-LIVE, a founder decision). |
| C2 | Privacy policy content is accurate | **GAP** | It must add or fix the following. (a) Item 4 says "We do not store the text after processing". Anthropic keeps API inputs for up to 30 days by default unless zero data retention is agreed, so the sentence must name the provider's retention. (b) It does not mention Cloudflare (hosting) or **IP-address rate limiting**. (c) It does not say the anonymous ID + AI usage counters are stored on Promptly's server, or for how long (no TTL today). (d) Data retention and deletion-request procedure (5.1.1(i) requires it). (e) Third parties give "the same or equal protection" (5.1.1(i)). (f) Contact email and controller identity. (g) Item 6 (analytics) is premature while no provider exists. |
| C3 | Third-party AI: clear disclosure **and explicit permission** (5.1.2(i): "including with third-party AI, and obtain explicit permission before doing so") | **DONE (checked 2026-12-10)** | A consent card naming Anthropic, what is sent and the retention, with Allow / Not now, before the first AI request (`src/app/studio.tsx:201-204`, `en.ts` `studio.disclosure`). Hidden entirely in v1 (AI off). |
| C4 | Analytics consent | **DONE (2026-12-13)** | `analyticsEnabled: false` by default (`src/state/settings.ts:85`), and Settings › Privacy hides the toggle while no provider is configured (`src/app/settings/privacy.tsx:35-41`). No provider is wired; the privacy page says this version collects no usage statistics. Re-check when a provider is approved. |
| C5 | App Privacy label (ASC) | **GAP** | Answers drafted in `app-privacy-ios.md` §2. **DECISION** on "linked" (Note L). |
| C6 | Privacy manifest (`PrivacyInfo.xcprivacy`) | **DONE in config, VERIFY on upload** | `ios.privacyManifests` in `app.json:19` (required-reason APIs, collected data types, `NSPrivacyTracking: false`). **VERIFY** by uploading to TestFlight and checking for Apple's e-mail. |
| C7 | Play Data safety form | **GAP** | Answers drafted in `data-safety-android.md` §3. |
| C8 | Purpose strings | **DONE** | Camera, Microphone, SpeechRecognition and Face ID in `app.json` (`ios.infoPlist`; the app never asks for Face ID, but `expo-secure-store` references `LAContext`, found by the first device archive, 2026-12-25); photo add in the expo-media-library plugin (`app.json:119`). Export uses add-only access (`requestPermissionsAsync(true)`). |
| C9 | Permissions minimised (Android) | **DONE (CI record 2026-12-18)** | Only CAMERA and RECORD_AUDIO are requested at runtime; READ_MEDIA_*, location and overlay are in `blockedPermissions` (`app.json`), so no Photo/Video Permissions declaration should be needed. The merged release manifest on promptly-ci run 50210873953 (android job 154854786876) declares 14 permissions: CAMERA, RECORD_AUDIO, INTERNET, MODIFY_AUDIO_SETTINGS, VIBRATE, READ_EXTERNAL_STORAGE and WRITE_EXTERNAL_STORAGE (both `maxSdkVersion=32`), ACCESS_NETWORK_STATE and `com.android.vending.BILLING` (Play Billing), USE_BIOMETRIC and USE_FINGERPRINT (androidx.biometric through expo-secure-store; the app shows no biometric prompt), WAKE_LOCK (androidx.media3:media3-exoplayer 1.11.1, through expo-video, the take player; from the merger's blame lines on promptly-ci run 50214917761, android job 154868190789), `com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE` (installreferrer, through expo-application) and `<package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (androidx.core). **No AD_ID, no READ_MEDIA_*, no FOREGROUND_SERVICE_*.** Step "Android permissions in the merged manifest (C9)" (`scripts/androidPermissions.js`) gates since then: a new permission fails the job. Full list and sources: `data-safety-android.md` §4. |
| C10 | Account deletion (5.1.1(v)) | **N/A (DONE)** | No account creation anywhere. Play: answer "no account creation". "Delete all my data" stays (`src/app/settings/privacy.tsx:106-126`). |
| C11 | Local "Delete all my data" completeness | **DONE (2026-12-13)** | It deletes recordings, scripts, folders, settings and the diagnostics log (`src/app/settings/privacy.tsx:126-150`), then empties `recordings/`, `exports/`, `scratch/` and `DocumentPicker/` (`wipeLocalFiles` in `src/services/files.ts`). On Android it also deletes the Voice Follow recognizer's raw mic stream (`<cache>/temp_<uuid>.pcm`, written by expo-speech-recognition and left behind when the app is killed mid-take); the same files are cleaned at launch when written before that session (`cleanRecognizerPcm`). On iOS it also empties the picker's `tmp/*-Inbox` copies. It keeps the free-trial counter and the anonymous purchase ID on purpose, and says so in the confirm text (`en.ts` `privacy.deleteAllConfirm`) and on the privacy page. Server data is deleted on request (C12). |
| C12 | User can find their support ID for deletion requests | **DONE (2026-12-13)** | Settings › Privacy & data shows the anonymous purchase ID with tap-to-copy (`src/app/settings/privacy.tsx:45-71,185`, `en.ts` `privacy.purchaseId`). Procedure: `data-deletion-runbook.md`; user-facing: support FAQ "How do I ask you to delete data linked to my purchases?" (`apps/promptly/support/index.html`, `apps/promptly/he/support/index.html`). |
| C13 | Tracking / ATT | **DONE (N/A)** | No tracking, no IDFA, no ATT prompt needed. `NSPrivacyTracking: false` (`app.json:20`). |
| C14 | Encryption export compliance | **DONE** | `ITSAppUsesNonExemptEncryption: false` (`app.json:17`, HTTPS only). |

## D. AI-generated content

| # | Item | Status | Evidence / gap |
|---|---|---|---|
| D1 | Play AI-Generated Content policy: in-app report or flag for AI output | **DONE in app (checked 2026-12-18)** | AI Script Studio has a "Report" action on each draft (`src/app/studio.tsx:211-217`, button at :338): it logs `ai_output_reported` (no content) and opens an email to the support address; nothing is sent automatically. Only reachable when AI is on (F10). Not tested on a device. |
| D2 | Safety of generated content | **DONE (server prompt)** | `server/src/prompts.ts:15` (`SYSTEM_PROMPT`): no fabricated facts, injection-resistant wrapping. Refusals map to 422. `studio.draftNote` warns users to check facts. Only relevant when AI is on (off in v1). |
| D3 | Age rating questionnaire (Apple + IARC) | **GAP** | Answer the AI or user-generated-content questions honestly. The policy says not for under-13. |
| D4 | Free AI abuse controls before enabling | **GAP (server)** | `server/src/entitlements.ts` note: device attestation (App Attest / Play Integrity) is required before free AI goes to production. `AI_ENABLED=false` today. Enabling it needs founder approval. |

## E. Metadata and review

| # | Item | Status | Evidence / gap |
|---|---|---|---|
| E1 | Bundle ID / package | **GAP** | `app.promptly.placeholder` in `app.json`. The final name is not decided (store-listing-draft.md). |
| E2 | Review notes | **DONE (2026-12-13)** | `docs/launch/app-review-notes.md`, rewritten for the launch build (AI off, captions as SRT, Voice Follow free for 10 takes) and guarded by `scripts/__tests__/appReviewNotes.test.js`. |
| E3 | Store description claims | **VERIFY** | "follows your voice" and "on your device" still need device evidence. The privacy claim now reads "Your scripts and videos are stored on your phone" (approved 2026-12-13), and `node scripts/storeClaims.js --site` reports 0 conflicts for every release profile (gating step in CI). |
| E4 | Subscription disclosure in the store description (Apple places it in the description or EULA field) | **GAP** | Draft line exists in store-listing-draft.md. The final text needs prices, period, renewal, and the Terms and Privacy URLs. |
| E5 | Support URL and contact | **DONE (2026-12-13), URL VERIFY** | Support address decided: the founder's (`src/services/config.ts:36`). Support URL `config.supportUrl` (`config.ts:40`) → `apps/promptly/support/` (EN) with a Hebrew page at `apps/promptly/he/support/`. **VERIFY:** the URL returns 200 once the branch is merged to `main` (`submission-open-items.md`). Re-checked 2026-12-18: `main` is still at b4c5b02 and has no `apps/promptly/` (raw.githubusercontent.com returns 404 for `apps/promptly/privacy/index.html` on main), so the URLs are not served yet (LEGAL-PAGES-LIVE, a founder decision). |
| E6 | Screenshots are real captures | **GAP** | Captured from the simulator/emulator by the store-screenshots workflow; they must show the production build (no AI Studio, no burn-in toggle). Plan: `docs/launch/screenshots-and-preview-2026-12-08.md`. |

## F. Verification status of external requirements (2026-10-20)

- **Fetched and quoted:** Apple App Review Guidelines (page says "Last Updated: October 16, 2026"), Apple App Privacy Details page, Apple Auto-renewable Subscriptions page, Apple required-reason API docs and reason codes (through the developer.apple.com doc JSON), Expo privacy guide **source** on GitHub `main`, and RevenueCat's iOS `PrivacyInfo.xcprivacy` on GitHub `main`.
- **Blocked by network policy (proxy 403), so only search snippets were used:** docs.expo.dev, revenuecat.com docs, support.google.com (Play Data safety, Photo/Video Permissions, Subscriptions, AI-Generated Content), and privacy.claude.com (Anthropic retention). Re-read each one manually before submission. The URLs are in the verification logs of the two companion docs.
- **Not checked at all:** the text of Schedule 2 of the Apple DPLA (developer.apple.com/support/terms). The A4 wording follows common practice and must be confirmed by legal.

## Status update (2026-10-20, after founder decisions)
- DONE: `ios.privacyManifests` in app.json — required-reason APIs + collected data types, with purchase
  history / user ID / usage data declared **linked** (founder decision: declare).
- DONE: Privacy policy, Terms of Use and Support pages hosted in this repo's site at
  `apps/promptly/{privacy,terms,support}/`; default URLs in `src/services/config.ts`
  (`https://hvkh22-sudo.github.io/borderpixel/apps/promptly/...` — confirm GitHub Pages is enabled or
  set `EXPO_PUBLIC_SITE_URL`). Paywall Terms/Privacy links now always appear.
- DONE: AI consent naming Anthropic (5.1.2(i)); report-draft control (Play generative AI); analytics
  opt-in default; analytics event fields restricted to enums; lifetime paywall copy; credit pack one-time.
- OPEN: legal review of the published pages; App Store Connect / Play Console privacy forms entry.
