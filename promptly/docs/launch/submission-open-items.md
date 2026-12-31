# Open items before App Store submission (2026-11-28, refreshed 2026-12-25)

What the code and docs can't settle alone. Each is a founder decision or a check only possible outside
this cloud environment. The order of work is in `release-checklist-he.md`.

## Start now (lead time)
- **Paid Apps Agreement, tax forms, bank account** in App Store Connect. Nothing sells without them, not
  even in the sandbox; no guaranteed processing time.
- **EU trader declaration** (App Store Connect › Business) before the first submission. A trader's
  address or P.O. box, phone and e-mail are public on the EU product page and are verified. Founder
  decision; a lawyer or accountant can confirm. Fallback: release without the EU countries, add them later.
- **Google Play closed test** (new personal account: 12+ testers, 14 days in a row, plus a real Android
  phone verified in the Play Console app). Android cannot be public next week
  (`docs/testing/android-play-he.md`).

- **Register the App ID with the Declared Age Range capability** (founder, about 3 minutes, before the first
  signing): `age-signal.md`. Expo's tool does not switch it on.

## Verify
- The new legal pages (D15) are on `main` since 2026-12-30 (`d05790b`, founder approved) and the site build
  passed. The live pages could not be opened from here; the founder opens each once.
- **Legal pages: on the site since 2026-12-27, not opened in a browser yet.** The founder approved publishing
  `apps/promptly/` (that folder only): `main` is `7d09ec3`, and the "pages build and deployment" run
  52143445810 succeeded. The app and the store texts link to
  `https://hvkh22-sudo.github.io/borderpixel/apps/promptly/{privacy,terms,support}/` (`src/services/config.ts`).
  github.io cannot be reached from this environment, so the founder opens each link once on a phone. The
  pages carry the name "Verbelo" since 2026-12-28: the founder approved it, `main` is `ef59fda` (seven files,
  only the name changed) and GitHub Pages deployed it. **They must say "Camfident" before submission**
  (renamed 2026-12-31, D16): the new pages are ready on the work branch and need the founder's approval.
- **Products in App Store Connect** match the app: Pro Monthly + Pro Annual in one subscription group,
  Pro Lifetime non-consumable; no AI credit pack while AI is off; no intro offer (the paywall doesn't show
  trial terms).
- **RevenueCat (iOS):** In-App Purchase key uploaded and the `RC_IOS_KEY` secret set before the build that
  goes to review (`revenuecat-setup-he.md`).

## Decide
- Prices, age rating answers and the Device ID answer were decided on 2026-12-30 (D15); the founder enters
  them. The name is decided: Camfident
  (2026-12-31, `DECISIONS.md` D16). The bundle id and the Android
  package are decided: `com.borderpixel.teleprompter` (2026-12-27, `DECISIONS.md` D13).
- **Trader status** (above).
- **Legal review** of the published privacy and terms pages. The wording was decided 2026-12-13
  (`privacy-consistency-2026-12-10.md`); the founder has no lawyer for now (2026-12-30), so the review is not done.

Already decided on 2026-12-13 and not open: support e-mail (the default in `src/services/config.ts`),
iPad supported (so rows IPAD-01 to IPAD-03 of `docs/testing/test-plan.md` must pass on a real iPad),
10 free Voice Follow takes then Pro, anonymous purchase ID as the support ID
(`data-deletion-runbook.md`).

## When the AI service is turned on (not for the first release)
- **Sandbox purchases get no paid AI allowance on the server** (security fix 2026-11-30), while the
  app shows them as Pro. For TestFlight / internal testers and for App Review, point review and test
  builds at a Worker with `ALLOW_SANDBOX_PURCHASES=true`, or reviewers will hit the free AI limit
  after 5 requests despite "Pro".
- Set `PAID_REQUIRES_INTEGRITY=true` first (security review 2026-11-01).
