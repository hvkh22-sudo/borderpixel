# App Store listing (DRAFT — name, claims and prices need founder approval)

Paste-ready text per locale in `metadata/<locale>/`. Limits are App Store Connect's and are checked by
`scripts/__tests__/storeMetadata.test.js`: name ≤ 30, subtitle ≤ 30, keywords ≤ 100 (comma-separated,
no spaces after commas), promotional text ≤ 170, description ≤ 4000 characters.

Other App Store Connect fields, one file each per locale: `support_url.txt`, `marketing_url.txt`,
`privacy_url.txt` (the defaults in `src/services/config.ts`, so the listing links where the app links)
and `copyright.txt` (the name in the site footer; App Store Connect wants "<year> <owner>", no URL).
The test checks them against `config.ts` and `../apps/promptly/index.html`. The URLs work only once
GitHub Pages serves `apps/promptly` (the founder merges to `main`). Categories: `categories.md`
(a recommendation, founder decides).

Keywords add words only: no word of the name or subtitle (Apple indexes those already), no third-party
trademark and no "AI" (guideline 2.3.7). `scripts/__tests__/storeMetadata.test.js` and
`node scripts/storeClaims.js` check this.

Claims to keep true: no AI wording while the AI service ships off; "made on your phone" for captions
(enforced on iPhone since 2026-10-31); Voice Follow on-device depends on the language and platform.
"Promptly" is a working name (conflicts exist, see docs/research/market-positioning.md §5).

## TestFlight
`testflight/what_to_test.{en-US,he}.txt` — paste into App Store Connect → TestFlight → the build →
"What to Test" (max 4000 characters). External testing also asks for a beta description and a
feedback email (use the support address); the App Store description works as the beta description.
The notes are for the build testers actually get: the `testflight` profile, which has the production
flags (burn-in off, no AI service; the test checks the two profiles match). They ask testers to use up
the free Voice Follow takes (the number is checked against `LIMITS.freeVoiceFollowSessions`), to try
Restore and an iPad, and they quote only labels from the app's dictionaries. `storeClaims` checks them
against the `testflight` profile. Internal `preview` builds (burn-in on) are not sent through TestFlight.

## Google Play
`play/<locale>/{title,short_description,full_description}.txt` — limits 30 / 80 / 4000, checked by
the same test. Store settings (not per language): `play/contact_email.txt` (the support address),
`play/website.txt` and `play/privacy_policy_url.txt`, checked against `config.ts`. `play/feature-graphic.png` (1024×500, no alpha) is made by `scripts/feature-graphic.py`
(re-run after the final name). Phone screenshots: the `android-e2e` CI job runs the store flow in
English (`.github/scripts/play-store-android.sh`), trims them to Play's 2:1 limit and puts them in the
`promptly-android-e2e` artifact under `e2e/play/`.
