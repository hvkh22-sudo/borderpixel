# Crash reporting: proposal (draft 2026-12-09, needs founder approval)

**Decision needed:** whether 1.0.0 ships with a crash reporter. It would be a new processor
(crash data leaves the phone), it changes the privacy labels, and a paid plan is a new cost. Nothing
is installed; this is a proposal only.

## Why consider it
- There are no over-the-air updates and no analytics at launch, so the only crash signal today is the
  store consoles: App Store Connect (crashes from users who share diagnostics with developers) and Play
  Console Android vitals. Both are delayed and partial.
- Most launch risk sits in native code that has never run on a phone (camera, audio mux, burn-in).
  A stack trace from the first users would shorten every S1 hotfix.

## Options
| Option | Cost (check before deciding) | What leaves the phone | Notes |
|---|---|---|---|
| Store consoles only (today) | free | nothing new | no setup; slow, opt-in on iOS |
| Sentry, Developer plan | free, 1 user, about 5,000 errors/month | crash/error reports, device model, OS, app version | `@sentry/react-native` has an Expo config plugin; source maps need an upload token in CI |
| Sentry, Team plan | about $26/month billed yearly ($29 monthly), 50,000 errors | same | only if volume outgrows the free plan |
| Firebase Crashlytics | free | crash reports, device data, an installation id | adds Google Firebase to the app and its privacy label |

Prices are from Sentry's pricing page and third-party summaries read on 2026-12-09; confirm on
sentry.io/pricing before deciding.

## Recommendation
Sentry on the free Developer plan, crashes and errors only. Settings:
- no performance tracing, no session replay, no screenshots;
- `sendDefaultPii: false`, a `beforeSend` that drops breadcrumbs carrying UI text, and no script text,
  transcript or file path in error messages (`logDiagnostic` already keeps codes and short messages, with file paths removed);
- crash reports only from release builds.

## What changes if approved
1. Privacy labels: App Store "Crash Data" and "Other Diagnostic Data", not linked to the user, not
   used for tracking. Play Data safety: "Crash logs" and "Diagnostics", collected, not shared.
2. Privacy policy: name the processor and the retention period.
3. One new CI secret (source map upload token), entered by the founder.
4. A device check that a test crash arrives with a readable stack trace and no user content.
