# Rename checklist (for when the final name is chosen)

"Promptly" is a working name. The bundle id is still `app.promptly.placeholder`, so the final name
and the final bundle id can be set together before the first store upload. After the first upload
the bundle id / package can never change for that store listing.

Collected on 2026-12-07 with `grep -rn Promptly` (excluding node_modules and generated ios/android).

## Must change before the first store upload
| Where | What |
|---|---|
| `app.json` | `expo.name`, `slug`, `scheme` (deep links `promptly://`), `ios.bundleIdentifier`, `android.package` (both `app.promptly.placeholder`) |
| `.maestro/**/*.yaml` | `appId: app.promptly.placeholder` and `promptly://` links (E2E) |
| `src/localization/en.ts` (14) and `he.ts` (15) | visible strings: permission text, "Promptly Pro", backup dialog title, … |
| `src/features/scripts/sample.ts` | Hebrew sample script title mentions the name |
| `src/app/index.tsx` | the Home title |
| `store/metadata/**`, `store/play/**`, `store/testflight/**` | store name, descriptions, TestFlight notes |
| `../apps/promptly/` (the static site: privacy, terms, support) | page text and the URL path (`config.ts` default `SITE`) |
| `modules/promptly-media` | native module name: internal only, can stay |
| RevenueCat project, App Store Connect app, Play Console app | created with the final name and bundle id |

## Can stay
- Internal identifiers (`PromptlyMedia`, file names, docs, the repository folder).

## One command (2026-12-09)
`node scripts/rename.js --name "<Name>" --scheme <scheme> --id <reverse.dns.id>` prints every file it
would change (66 today); add `--write` to apply. It covers the visible name in the seven UI
dictionaries, the iOS permission texts, the sample scripts and templates, the Home title
(`APP_NAME` in `src/services/config.ts`), the store texts and the static site pages; `app.json`
(name, slug, scheme, both store ids); and the app id and `promptly://` links in E2E flows and CI.
It does not touch the RevenueCat, App Store Connect or Play Console setup, the site's URL path, or
internal identifiers. Unit-tested (`scripts/__tests__/rename.test.js`).

## Suggested order
1. Founder picks the name (and checks trademark and store availability).
2. One commit: app.json ids + scheme + Maestro appId/links + visible strings + sample + store texts + site.
3. Full CI run (E2E uses the new appId), then the first store builds with the new ids.
