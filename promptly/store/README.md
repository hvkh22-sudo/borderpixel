# App Store listing (DRAFT — name, claims and prices need founder approval)

Paste-ready text per locale in `metadata/<locale>/`: `en-US`, `he`, and (B93) `es-MX`, `pt-BR`, `fr-FR`,
`de-DE`, `ar-SA`, the app's seven languages. The five B93 languages are **machine translations,
native review pending (F15)**: each of those folders (and its Play twin) has a `review-status.md` that
says so, and nothing from them is pasted before a native speaker signs it off (then that file records
the reviewer and date, B122). Spanish is the Latin-American `es-MX` (the app's spelling, "video"); an
`es-ES` listing can start from it after review. Limits are App Store Connect's and are checked by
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
The name is Camfident (founder decision 2026-12-31, `DECISIONS.md` D16). It is not a trademark clearance.

## In-app purchases
`in-app-purchases.md`: the products, the subscription group and their texts per language, and the order
of steps in App Store Connect.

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
the same test. Folders use Play's language codes: `en-US`, `he-IL`, `es-419` (Spanish, Latin America),
`pt-BR`, `fr-FR`, `de-DE`, `ar`. **Hebrew in Play's tools is `iw-IL`** (the old ISO code, which the
Play Console language list and the Play Developer API use for Hebrew), not `he-IL`: pick "Hebrew –
iw-IL" in the console, and map `he-IL` to `iw-IL` in any upload tool (fastlane `supply` reads folders
by Play code). The folder keeps the name `he-IL` because the tests and docs use it. Not re-checked
against Google's supported-languages page from this environment (support.google.com is not reachable
here); check it once when adding the Hebrew listing (B95). Store settings (not per language): `play/contact_email.txt` (the support address),
`play/website.txt` and `play/privacy_policy_url.txt`, checked against `config.ts`. `play/feature-graphic.png` (1024×500, no alpha) is made by `scripts/feature-graphic.py`
(re-run after the final name). Phone screenshots: the `android-e2e` CI job runs the store flow in
English (`.github/scripts/play-store-android.sh`), trims them to Play's 2:1 limit and puts them in the
`promptly-android-e2e` artifact under `e2e/play/`.

## Release notes ("What's New")
`release-notes/<lang>.txt` for `en`, `he`, `es`, `pt`, `fr`, `de`, `ar` (B94). Google Play asks for
release notes on every update (max 500 characters per language); the App Store asks for "What's New"
from version 1.0.1 on (max 4000). Each file is a template: replace the `[CHANGE]` line with one line
per change people will notice (in that language), or delete it for a fix-only hotfix, then paste the
same text into both consoles (App Store: `en-US`, `he`, `es-MX`, `pt-BR`, `fr-FR`, `de-DE`, `ar-SA`; Play:
`en-US`, `iw-IL`, `es-419`, `pt-BR`, `fr-FR`, `de-DE`, `ar`). The test keeps each template at 300
characters or fewer so the filled-in notes still fit Play's 500, and free of AI and burn-in claims; run
`node scripts/storeClaims.js` on the filled-in text too. es, pt, fr, de and ar are machine translations
(native review pending, F15). Release step: fill in the notes before the store upload of every
release, hotfixes included (`docs/launch/release-day-runbook.md`, "Release notes" and "Hotfix path").
