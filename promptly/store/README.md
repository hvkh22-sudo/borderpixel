# App Store listing (DRAFT — name, claims and prices need founder approval)

Paste-ready text per locale in `metadata/<locale>/`. Limits are App Store Connect's and are checked by
`scripts/__tests__/storeMetadata.test.js`: name ≤ 30, subtitle ≤ 30, keywords ≤ 100 (comma-separated,
no spaces after commas), promotional text ≤ 170, description ≤ 4000 characters.

Claims to keep true: no AI wording while the AI service ships off; "made on your phone" for captions
(enforced on iPhone since 2026-10-31); Voice Follow on-device depends on the language and platform.
"Promptly" is a working name (conflicts exist, see docs/research/market-positioning.md §5).

## TestFlight
`testflight/what_to_test.{en-US,he}.txt` — paste into App Store Connect → TestFlight → the build →
"What to Test" (max 4000 characters). External testing also asks for a beta description and a
feedback email (use the support address); the App Store description works as the beta description.

## Google Play
`play/<locale>/{title,short_description,full_description}.txt` — limits 30 / 80 / 4000, checked by
the same test. `play/feature-graphic.png` (1024×500, no alpha) is made by `scripts/feature-graphic.py`
(re-run after the final name). Phone screenshots: the `android-e2e` CI job runs the store flow in
English (`.github/scripts/play-store-android.sh`), trims them to Play's 2:1 limit and puts them in the
`promptly-android-e2e` artifact under `e2e/play/`.
