# Release-day runbook (draft 2026-12-09)

The mechanics of releasing 1.0.0 and of reacting when something goes wrong. The marketing side
(channels, day-by-day posts, metrics, decision points) is in `launch-plan-2-weeks-2026-12-08.md`.
Every store action here needs founder approval; nothing is submitted or released automatically.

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
- [ ] The device tests passed on both platforms (`iphone-first-test-he.md`,
      `device-smoke-25min-he.md`), on the exact build being released.
- [ ] `node scripts/storeClaims.js --site` reports **0 conflicts** for every release profile
      (`testflight`, `play`, `production`; 0 on 2026-12-13).
- [ ] `npx jest scripts/__tests__/releaseProfiles.test.js` passes: no release profile turns burn-in,
      the AI URL or the Diagnostics overrides on. Also check EAS → Environment variables has no
      `EXPO_PUBLIC_FLAG_BURN_IN` or `EXPO_PUBLIC_AI_BASE_URL` for those profiles (the test cannot see them).
- [ ] `npm audit --omit=dev` re-run; results in `docs/security/dependency-audit.md`.
- [ ] Support e-mail decided and set (`EXPO_PUBLIC_SUPPORT_EMAIL`); today it falls back to a
      personal address.
- [ ] Final name applied with `node scripts/rename.js … --write`, full CI green after it.
- [ ] Products live in both stores and in RevenueCat with matching ids; a sandbox purchase and a
      restore worked on a device.
- [ ] Privacy policy and terms pages public; URLs set in both consoles.
- [ ] `AI_ENABLED=false` on the Worker, unless the founder has approved turning AI on.

## Release settings
- **App Store:** choose "Manually release this version", so approval does not publish by itself.
  After approval, release with **Phased release for automatic updates** on (7 days). Phased release
  only affects auto-updates of existing users; for 1.0.0 every install is new, so it changes nothing
  on day one, but leave it on for later versions.
- **Google Play:** production with a **staged rollout**: 20 % on day 0, 50 % on day 2, 100 % on day 4
  if Android vitals and reviews are calm. (Personal developer accounts first need the closed test;
  see `docs/testing/android-play-he.md`.)

## Day 0 checks (first 2 hours after release)
1. Install from the store on one iPhone and one Android phone (not TestFlight, not the CI APK).
2. Record a 15-second Timed take, add captions, export to Photos/Gallery, play it back. Check the
   prompter text is not in the video and the sound is in sync.
3. Open the paywall; check prices show in the local currency. Do not buy with a real card unless the
   founder wants to; use "Restore" to check the restore path.
4. Open Help › Contact support; check it opens a mail draft to the support address.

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
4. Build and submit through `promptly-testflight` / `promptly-play` (founder approval for submission).
   They build the `testflight` / `play` profiles, which are release profiles: burn-in off, no AI URL.
   Do not add `EXPO_PUBLIC_FLAG_BURN_IN` to them for a hotfix; the guard test fails on it.
5. App Store: for S1, request an expedited review in App Store Connect (Contact us › App Review),
   one sentence on the user impact.
6. Note the fix in `CHANGELOG.md` and reply to the users who reported it.

## If App Review rejects the build
- Read the guideline number. The common ones for this app: 2.1 (crash or incomplete feature: check
  the review notes explain that AI is off and how to reach every feature), 3.1.2 (subscription
  wording: the paywall shows price, period, renewal and links to terms and privacy), 5.1.1 (privacy:
  camera, microphone and speech permission texts say why).
- Reply in Resolution Center with facts, not argument; attach a short screen recording if a flow was
  missed. Review notes: `app-review-notes.md`.
