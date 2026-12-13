# Open items before App Store submission (2026-11-28)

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
- **Legal page wording** (legal representation): the privacy page doesn't mention the optional analytics
  (fine while no provider is wired); the terms page mentions free AI requests, which a build with AI off
  doesn't offer; contact is a personal Gmail address on all three pages and in the app
  (`EXPO_PUBLIC_SUPPORT_EMAIL` default).
- **Support ID for deletion requests** (checklist C12): the only identifier is the RevenueCat anonymous ID,
  which also authorizes AI quota (security review 2026-11-01). Showing it for copy-paste is safe only with
  `PAID_REQUIRES_INTEGRITY=true`; otherwise prefer handling deletion requests by purchase receipt.
- **Name, prices, bundle id**; age rating questionnaire answers (draft in `age-rating.md`).
- **iPad.** `ios.supportsTablet` is true, so App Store Connect asks for 13-inch iPad screenshots and
  App Review also tries the app on an iPad. Keep it (the screenshot workflow makes iPad shots too) or
  set it to false for v1 (iPhone only; iPads still run the iPhone version). Founder's call.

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

## From the English copy review (2026-12-02) — founder's call
- **Headline** "Speak naturally. Never lose your place." is an absolute promise (the app itself has a
  "lost your place" state). Alternative: "Keep your place." Shown on the welcome screen and in the
  first store screenshot.
- **"Photos"** is used for saving on both platforms. On Android many phones call it Gallery; a
  per-platform wording ("Save to Gallery") is a small change if wanted.
- **Support contact**: if `EXPO_PUBLIC_SUPPORT_EMAIL` is ever empty the Help screen says "Support
  contact will be available at launch" — never ship that state.
