# Open items before App Store submission (2026-11-28, refreshed 2026-12-13)

What the code and docs can't settle alone. Each is a founder decision or a check only possible outside
this cloud environment.

## Verify
- **Legal pages are live: NOT YET (checked 2026-12-13, B10).** The app links to
  `https://hvkh22-sudo.github.io/borderpixel/apps/promptly/{privacy,terms,support}/` (`src/services/config.ts`).
  Read-only GitHub API checks today:
  - `gh api repos/hvkh22-sudo/borderpixel/pages` and `pages/builds/latest`: refused by this environment's
    proxy (HTTP 403, "path not permitted"), so the Pages source setting could not be read directly.
  - The repository has Pages on (`has_pages: true`), default branch `main`. The last
    "pages build and deployment" run is from 2026-08-07 (success, `main` @ `b4c5b02`), deployed to
    `https://hvkh22-sudo.github.io/borderpixel/`.
  - `main` is still `b4c5b02` ("Add BorderPixel privacy policy"): its root holds only `index.html`,
    `privacy/` and `support/` of the BorderPixel site. `apps/promptly/` does not exist on `main` (contents
    API 404); it exists only on the working branch `claude/youthful-volta-vdsr0x`.
  - github.io itself cannot be reached from this environment (proxy 403), so no URL was fetched.
  **Conclusion:** unless Pages is set to serve another branch (not visible from here), the three Promptly
  URLs return 404 today. Fix (founder action, not autonomous): merge the Promptly branch into `main`, or
  point Pages at a branch that has `apps/promptly/`, then open each link in a browser and expect 200.
  App Store Connect needs the Privacy Policy URL and a Support URL; Play needs the privacy URL.
- **Products in App Store Connect** match the app: Pro Monthly + Pro Annual in one subscription group,
  Pro Lifetime non-consumable; no AI credit pack while AI is off; no intro offer (the paywall doesn't show
  trial terms).

## Decide
- **Name, prices, bundle id**; age rating questionnaire answers (draft in `age-rating.md`). Still open.
- **Legal page wording** (legal representation). The pages were reworded with the approved privacy
  wording and dated December 13, 2026 (`privacy-consistency-2026-12-10.md`, "Founder decision
  2026-12-13"): the privacy page says this version collects no usage statistics, and the terms page
  limits the AI paragraphs to "if and when AI features are available in your version"
  (`apps/promptly/terms/index.html:68,74,77`). A legal review of the published pages is still open.
  Decided 2026-12-13 (wording); legal review open.
- **Support e-mail.** The founder's address is the support address: `src/services/config.ts:36`
  (`EXPO_PUBLIC_SUPPORT_EMAIL` default), the three site pages and the Hebrew support page. No role address
  is needed for launch. Decided 2026-12-13.
- **Support ID for deletion requests** (checklist C12). The anonymous purchase ID is shown in
  Settings › Privacy & data with tap-to-copy (`src/localization/en.ts` `privacy.purchaseId`), and the
  procedure is `data-deletion-runbook.md`. With AI off the ID authorizes no AI quota, so showing it is
  safe for launch; before AI is turned on, set `PAID_REQUIRES_INTEGRITY=true` (security review
  2026-11-01). Decided 2026-12-13.
- **iPad.** Supported: `ios.supportsTablet` stays `true` (`app.json:11`). App Store Connect therefore
  needs 13-inch iPad screenshots (the screenshot workflow makes them), and App Review may try the app
  on an iPad, so the iPad rows in `docs/testing/test-plan.md` (IPAD-01 to IPAD-03) must pass on a real
  iPad before submission. Decided 2026-12-13.
- **Free tier.** Voice Follow is free for 10 takes (`src/features/monetization/entitlements.ts:105`,
  `LIMITS.freeVoiceFollowSessions`) and then Pro; every other feature is free. Decided 2026-12-13.

## Done in code (2026-11-28)
- No AI entry points or AI promises when the AI service is off (create sheet, editor, paywall, listing).
- Paywall: plan-specific price/period/renewal text by the button; button says "Subscribe" / "Buy Lifetime".
- Splash screen configured; icon 1024×1024 without alpha; privacy manifest verified by prebuild.
- Paste-ready metadata (EN + HE) with limit checks; App Review notes with the app's exact labels.

## When the AI service is turned on (not for the first release)
- **Sandbox purchases get no paid AI allowance on the server** (security fix 2026-11-30), while the
  app shows them as Pro. For TestFlight / internal testers and for App Review, point review and test
  builds at a Worker with `ALLOW_SANDBOX_PURCHASES=true`, or reviewers will hit the free AI limit
  after 5 requests despite "Pro".

## From the English copy review (2026-12-02) — open for the founder
- **Headline** (resolved, founder decision F11a): was "Speak naturally. Never lose your place.", now
  "Speak naturally. Keep your place." in all 7 languages, with no absolute promise. Store screenshots of
  the welcome screen taken before this change show the old text and must be captured again.
- **"Photos"** (resolved, founder decision F11b): Android now says "Gallery" in all 7 languages, iOS
  keeps "Photos". The Play-size screenshot subline of the export shot says Gallery too.
- **Support contact**: if `EXPO_PUBLIC_SUPPORT_EMAIL` is ever empty the Help screen says "Support
  contact will be available at launch" — never ship that state. The default in `src/services/config.ts:36`
  is the founder's address, so the release profiles (which set no `EXPO_PUBLIC_SUPPORT_EMAIL`) ship with it.
  Decided 2026-12-13.
