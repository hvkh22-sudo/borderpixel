# Release-day runbook (draft 2026-12-09, updated 2026-12-30)

The mechanics of releasing 1.0.0 and of reacting when something goes wrong. The marketing side
(channels, day-by-day posts, metrics, decision points) is in `launch-plan-2-weeks-2026-12-08.md`.
Every store action here needs founder approval; nothing is submitted or released automatically.

## Read first
- **Paid Apps Agreement, tax forms and bank account** (App Store Connect › Business) must be Active:
  nothing sells before that, not even in the sandbox, and Apple gives no guaranteed time.
- **App ID:** registered by hand on developer.apple.com with **Declared Age Range** ticked, before the first
  signing (`age-signal.md`); Expo's tool does not switch that capability on, and signing is expected to fail without it.
- **EU Digital Services Act:** declare trader or non-trader before the first submission.
- **Google Play is not public next week:** a new personal account needs a closed test with 12+ testers
  for 14 days in a row first.

The founder's ordered list, with the explanations, is `release-checklist-he.md`. This file has the
mechanics. iOS and Android release separately; apply each check to the platform being released.

## Facts that shape the plan
- **No over-the-air updates.** `expo-updates` is not installed, so every fix, even a one-line
  string, is a new store build and a new review. Keep 1.0.0 small and fixes smaller.
- **No crash reporter.** Crashes are visible only in App Store Connect (TestFlight / Crashes, opt-in
  users) and Play Console (Android vitals). A Sentry-type service would need founder approval
  (cost and a new processor) and a privacy label change.
- **Feature flags are build-time** (`EXPO_PUBLIC_FLAG_*` in `eas.json`). A flag cannot be switched
  off in the field without a new build.
- **Store builds ship burn-in OFF and no AI URL** (founder decision 2026-12-13). The store workflows
  build the `testflight` and `play` profiles; with `production` these are the release profiles, and
  none sets `EXPO_PUBLIC_FLAG_BURN_IN`, `EXPO_PUBLIC_AI_BASE_URL` or `EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES`
  (`scripts/__tests__/releaseProfiles.test.js` fails otherwise). TestFlight testers therefore test
  exactly what ships. Burn-in and the Diagnostics burn-in override exist only in the internal
  `development` and `preview` builds.
- **Analytics is off** until a provider is approved; Settings › Privacy hides the toggle until then.

## Before pressing release (T-1 day)
- [ ] The device tests of the platform being released passed (`iphone-first-test-he.md` for iPhone,
      `device-smoke-25min-he.md`), on the exact build being released.
- [ ] `node scripts/storeClaims.js --site` reports **0 conflicts** for every release profile
      (`testflight`, `play`, `production`; 0 on 2026-12-13).
- [ ] `npx jest scripts/__tests__/releaseProfiles.test.js` passes: no release profile turns burn-in,
      the AI URL or the Diagnostics overrides on. Also check EAS → Environment variables has no
      `EXPO_PUBLIC_FLAG_BURN_IN` or `EXPO_PUBLIC_AI_BASE_URL` for those profiles (the test cannot see them).
- [ ] `npm audit --omit=dev` re-run; results in `docs/security/dependency-audit.md`.
- [ ] Final name applied with `node scripts/rename.js … --write`, full CI green after it.
- [ ] Paid Apps Agreement Active; products in the store and in RevenueCat with matching ids, and the
      RevenueCat keys set up (`revenuecat-setup-he.md`).
- [ ] On the exact build the paywall shows **three plans with prices**; a sandbox purchase and a restore
      worked on a device.
- [ ] Trader status declared. If a trader's verification is not finished, the EU countries are deselected
      in Pricing and Availability and added later.
- [ ] Privacy policy, terms and support pages public: the branch is merged to `main` and each of
      `…/apps/promptly/{privacy,terms,support}/` and `…/apps/promptly/he/support/` opens with HTTP 200
      in a browser (`submission-open-items.md`, "Verify"). URLs set in both consoles (field list below).
- [ ] iPad rows IPAD-01 to IPAD-03 of `docs/testing/test-plan.md` passed on a real iPad
      (`supportsTablet` is true, so App Review may test on one).
- [ ] Every field in "Store console fields" below is filled from its paste-ready file.
- [ ] `AI_ENABLED=false` on the Worker, unless the founder has approved turning AI on.

## Store console fields (paste-ready files)
Fill each field from its file; do not retype. The App Store files exist for the app's seven languages
(`store/metadata/`: `en-US`, `he`, `es-MX`, `pt-BR`, `fr-FR`, `de-DE`, `ar-SA`), and so do the Play files
(`store/play/`: `en-US`, `he-IL`, `es-419`, `pt-BR`, `fr-FR`, `de-DE`, `ar`; in the Play Console Hebrew is
`iw-IL`, see `store/README.md`). The five non-English, non-Hebrew folders are machine translations: each
has a `review-status.md`, and nothing from them is pasted before a native speaker signs it off (F15).
Limits are checked by `scripts/__tests__/storeMetadata.test.js`, and `node scripts/storeClaims.js --site`
checks the texts against the release builds.

**App Store Connect** (`store-page-push.md`: the workflow `promptly-store-page` can fill the texts and screenshots)
| Field | Where | File |
|---|---|---|
| Name | App Information (per language) | `store/metadata/<locale>/name.txt` |
| Subtitle | App Information (per language) | `store/metadata/<locale>/subtitle.txt` |
| Privacy Policy URL | App Information (per language) | `store/metadata/<locale>/privacy_url.txt` |
| Category (primary, secondary) | App Information | `store/categories.md` (recommendation; founder decides) |
| Age rating | App Information › Age Rating | `docs/launch/age-rating.md` |
| App Privacy answers | App Privacy | `docs/launch/app-privacy-ios.md` |
| Promotional text | Version page (per language) | `store/metadata/<locale>/promotional_text.txt` |
| Description | Version page (per language) | `store/metadata/<locale>/description.txt` |
| Keywords | Version page (per language) | `store/metadata/<locale>/keywords.txt` |
| Support URL | Version page (per language) | `store/metadata/<locale>/support_url.txt` |
| Marketing URL | Version page (per language) | `store/metadata/<locale>/marketing_url.txt` |
| Copyright | Version page | `store/metadata/<locale>/copyright.txt` |
| Screenshots: iPhone 6.9" and iPad 13" | Version page | artifact of the `promptly-store-screenshots` workflow (plan: `docs/launch/screenshots-and-preview-2026-12-08.md`) |
| App Review notes | Version page › App Review Information | the "Notes" block of `docs/launch/app-review-notes.md` (sign-in: not required) |
| Version release | Version page | "Manually release this version" (see Release settings) |
| In-app purchases | Monetization | product ids as in RevenueCat; prices are the founder's decision (`decisions-2026-12-06.md` §6) |
| Export compliance | build | none to answer: `ITSAppUsesNonExemptEncryption: false` (`app.json:17`) |
| What to Test (TestFlight only) | TestFlight › build | `store/testflight/what_to_test.<locale>.txt` |
| What's New (from 1.0.1 on; not asked for 1.0.0) | Version page (per language) | `store/release-notes/<lang>.txt`, filled in (see "Release notes" below) |

**Google Play Console**
| Field | Where | File |
|---|---|---|
| App name | Main store listing (per language) | `store/play/<locale>/title.txt` |
| Short description | Main store listing | `store/play/<locale>/short_description.txt` |
| Full description | Main store listing | `store/play/<locale>/full_description.txt` |
| Feature graphic | Main store listing | `store/play/feature-graphic.png` |
| Phone screenshots | Main store listing | `promptly-android-e2e` CI artifact, `e2e/play/` (`store/README.md`) |
| Category | Store settings | `store/categories.md` |
| Contact e-mail | Store settings | `store/play/contact_email.txt` |
| Website | Store settings | `store/play/website.txt` |
| Privacy policy | App content › Privacy policy | `store/play/privacy_policy_url.txt` |
| Data safety | App content › Data safety | `docs/launch/data-safety-android.md` |
| Content rating (IARC) | App content › Content rating | `docs/launch/age-rating.md`, "Google Play (IARC)" |
| App access | App content | all functionality is available without sign-in (no account) |
| Ads | App content | no ads |
| Target audience | App content | 13 and over (the policy says not for under-13; `age-rating.md`) |
| Release notes (every release) | the release page of the track (production or testing) › Release notes | `store/release-notes/<lang>.txt`, filled in (see "Release notes" below) |

### Release notes
Templates: `store/release-notes/<lang>.txt` for `en`, `he`, `es`, `pt`, `fr`, `de`, `ar` (`store/README.md`,
"Release notes"). Google Play asks for release notes on every release, up to 500 characters per
language (as `store/README.md` states; Google's help pages cannot be reached from this environment,
so check the console when filling it in). The App Store's "What's New in this Version" is not available
for the first version and is required for every later one, up to 4000 characters, localizable (App Store
Connect Help, "Platform version information", developer.apple.com, read 2026-12-14).
1. Replace the `[CHANGE]` line in each file with one line per change people will notice, in that
   language, or delete it for a fix-only release. Keep the result at 500 characters or fewer.
2. Run `node scripts/storeClaims.js --site`: it reads every `.txt` under `store/`, so the filled-in notes
   are checked for AI and burn-in claims against the release builds. Expect 0 conflicts.
3. Paste the same text into both consoles, per language (the table above).
4. Do not commit the filled-in text over the template: `scripts/__tests__/storeMetadata.test.js`
   expects exactly one `[CHANGE]` line and at most 300 characters per template. Restore the templates
   (`git checkout store/release-notes`) after pasting, or keep the filled-in notes in `CHANGELOG.md`.

## Confirm the build came from a release profile (before Submit)
Burn-in and the AI URL exist only in the internal `development` and `preview` builds. Before pressing
Submit (App Store) or sending a release to review (Play):
1. In the EAS dashboard, open the build you are about to submit and check its **build profile** is
   `testflight` (App Store) or `play` (Google Play), or `production`. A `preview` or `development`
   build must never be submitted; the workflows `promptly-testflight` / `promptly-play` build only the
   store profiles.
2. Check the build's commit is the one CI passed on, and that the App Store build number / Play version
   code is the one shown in App Store Connect / Play Console for the release.
3. On the exact build (TestFlight or the Play internal track): open a take with captions and tap Export.
   **Expected:** no "Burn captions into video" switch, the "Share captions (.srt)" button, and the
   note "Videos are exported without captions. Share the SRT file …" (`export.withCaptionsUnavailableBuild`). Settings › Diagnostics shows no burn-in override.
   The paywall shows no AI line. If any of these differ, stop: the build is not from a release profile.

## Submit version 1.0.0 (App Store)
1. On the 1.0.0 version page, under **Build**, choose the build that was tested.
2. Under **In-App Purchases and Subscriptions**, select all three products (`promptly_pro_monthly`,
   `promptly_pro_annual`, `promptly_lifetime`). The first purchases must be submitted with a version.
3. Choose "Manually release this version".
4. **Add for Review**, then **Submit**.

## Release settings
- **App Store:** choose "Manually release this version", so approval does not publish by itself.
  After approval, release with **Phased release for automatic updates** on (7 days). Phased release
  only affects auto-updates of existing users; for 1.0.0 every install is new, so it changes nothing
  on day one, but leave it on for later versions.
- **Google Play:** production with a **staged rollout**: 20 % on day 0, 50 % on day 2, 100 % on day 4,
  each step only if the gate below holds. (Personal developer accounts first need the closed test;
  see `docs/testing/android-play-he.md`.)

### Play rollout gates (Android vitals)
Thresholds are Google's published "bad behavior" thresholds for core vitals
(https://developer.android.com/topic/performance/vitals, read 2026-12-13): user-perceived crash rate
**1.09 %** overall and **8 %** per phone model; user-perceived ANR rate **0.47 %** overall and **8 %**
per phone model. Play judges them on a 28-day average, and above them it may lower the app's visibility
and warn on the listing. In the first days the sample is small and vitals may show no data at all (Play
shows data only when there is enough to keep it anonymous); then decide on the crash list and reviews.

| Step | Go on if | Halt the rollout (Play Console › Production › Halt) if |
|---|---|---|
| 20 % → 50 % (day 2) | crash rate < 0.5 % and ANR rate < 0.25 % overall (half the thresholds, to keep a margin); no phone model above 4 %; no S1 report | any S1; crash rate ≥ 1.09 % or ANR ≥ 0.47 % overall; one phone model ≥ 8 % |
| 50 % → 100 % (day 4) | same as above on the larger sample; no new crash cluster in the last 48 h | same as above |
| After 100 % | stay under 1.09 % / 0.47 % overall and 8 % per model | above a threshold: hotfix path, and say in replies which phones are affected |

App Store has no rollout gate for 1.0.0 (every install is new); watch App Store Connect › Crashes and
the TestFlight crash feedback with the same S1 rule.

## Day 0 checks (first 2 hours after release)
1. Install from the store on a phone of the released platform (not TestFlight, not the CI APK).
2. Record a 15-second Timed take, add captions, export to Photos/Gallery, play it back. Check the
   prompter text is not in the video and the sound is in sync.
3. Open the paywall; check prices show in the local currency. Do not buy with a real card unless the
   founder wants to; use "Restore" to check the restore path.
4. Open Help › Contact support; check it opens a mail draft to the support address.
5. **iPad:** install from the App Store on one iPad. Open the app, record a 15-second take in portrait
   and in landscape, export it, and open the paywall. Check nothing is cut off or stretched, and the
   prompter text is not in the video (test plan IPAD-01 to IPAD-03).
6. Open the support pages (EN and HE) and the privacy and terms links from the paywall: each opens
   (HTTP 200, not a GitHub 404).
7. On a free install, check the Set up screen shows "10 free Voice Follow takes left" (on a phone where
   Voice Follow is supported).

## Days 1-7: monitoring routine
About 20 minutes each morning, by the same person, noted in one line per day (date, numbers, actions).
- **Play Console › Android vitals:** crash and ANR rate overall and per phone model against the gates
  above; open every new crash cluster. Decide the next rollout step on days 2 and 4.
- **App Store Connect › Crashes** (and TestFlight feedback): any new crash signature with a stack in
  Promptly code is an S1 or S2 by the table below.
- **Reviews** in both stores: reply within 24 h to every 1-3 star review with a concrete answer from
  `support-replies.md`; tag the theme (Voice Follow, captions, purchases, other).
- **Support inbox:** answer within two business days (the promise on the support page); count messages
  by theme. Three reports of the same problem in a day is an S2 at least.
- **RevenueCat:** purchases and restores; a purchase without Pro in a report is S1.
- **Day 7:** short review: crash and ANR rates, top 3 support themes, the free-to-Pro decision data
  available (no analytics in v1, so only store and RevenueCat numbers), and whether a 1.0.1 is needed.

## Severity and response
| Level | Example | Response |
|---|---|---|
| S1 | crash on start; recordings lost; prompter text in the video; charged but no Pro | pause promotion; Play: halt rollout; App Store: pause phased release (if an update); hotfix build the same day; ask for an expedited review |
| S2 | a feature fails on some phones (Voice Follow, captions in one language) | reply to users with the workaround (Manual/Timed, SRT export); fix in the next planned update |
| S3 | wording, layout, translation | collect; ship with the next update |

## Hotfix path
1. Reproduce (device, OS version, steps). Fix on a branch, with a test that fails before the fix.
2. Bump `version` (e.g. 1.0.1) in `app.json` and `package.json`; build numbers are managed by EAS.
3. Full CI green; the device check above on the hotfix build.
4. Release notes: fill in `store/release-notes/<lang>.txt` for every language (one line on what the
   fix changes for users, or delete the `[CHANGE]` line for a fix-only release), run
   `node scripts/storeClaims.js --site`, and paste them into Play's release notes and the App Store's
   "What's New" (see "Release notes" above).
5. Build and submit through `promptly-testflight` / `promptly-play` (founder approval for submission).
   Both refuse to submit without their RevenueCat secret (`RC_IOS_KEY` / `RC_ANDROID_KEY`) unless
   `allow_no_purchases` is true (test builds only, never a release). `build_id` uploads a finished build
   again (Expo keeps builds about 30 days; it keeps the values it was built with). A run may wait in
   Expo's queue and take up to 6 hours. They build the `testflight` / `play` profiles, which are release profiles: burn-in off, no AI URL.
   Do not add `EXPO_PUBLIC_FLAG_BURN_IN` to them for a hotfix; the guard test fails on it.
6. App Store: for S1, request an expedited review in App Store Connect (Contact us › App Review),
   one sentence on the user impact.
7. Note the fix in `CHANGELOG.md` and reply to the users who reported it.

## If App Review rejects the build
- Read the guideline number. The common ones for this app: 2.1 (crash or incomplete feature: check
  the review notes explain that AI is off and how to reach every feature), 3.1.2 (subscription
  wording: the paywall shows price, period, renewal and links to terms and privacy), 5.1.1 (privacy:
  camera, microphone and speech permission texts say why).
- Reply in Resolution Center with facts, not argument; attach a short screen recording if a flow was
  missed. Review notes: `app-review-notes.md`.
