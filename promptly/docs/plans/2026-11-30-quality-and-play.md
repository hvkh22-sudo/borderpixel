# Quality pass + Google Play readiness — 2026-11-30 (founder: "do all of it, focus on testing and polish")

Rules unchanged: no spend, `AI_ENABLED` false, no submission, no production credentials, no final
name/prices, no destructive git. Nothing claimed as device-tested.

| # | Item | Focus |
|---|------|-------|
| Q1 | Edge-case audit: offline, storage full, permissions denied, interruption mid-take, app killed | quality |
| Q2 | Performance: long scripts (10k words), big libraries (500 takes), startup work | quality |
| Q3 | Accessibility on the record screen (labels, roles, live regions, large text) | quality |
| Q4 | Hebrew copy review (consistency with the glossary in he.ts, no English leftovers) | polish |
| Q5 | More E2E flows (folders, dark mode, iPad smoke) | tests |
| Q6 | Security review of app + server | quality |
| P1 | Play listing text EN + HE with limit checks (title 30, short 80, full 4000) | Play |
| P2 | Play screenshots from the emulator (phone), feature graphic 1024×500 | Play |
| P3 | Data safety draft re-check; build config (AAB, targetSdk, permissions) | Play |
| P4 | Workflow for Play internal testing (manual, needs founder secrets to run) | Play |
| M1 | App Preview script, landing page copy, launch post drafts | marketing |

## Status
- Q1 done — independent audit, 13 findings fixed with tests (permission gate, cold deep links,
  Voice Follow error text + speech prompt before the take, failed caption save, Open Settings for
  denied speech/Photos, not-found states, Android audio cut short reported, honest 'take kept'
  message, paywall Retry, free tier when purchases never loaded, recovered-take note).
- Q6 done — security review: sandbox purchases, timeout refunds, tag filter, deep-link param,
  workflow permissions fixed; integrity-cache pruning left open (AI off) in ai-proxy.md.
- P1 done (listing text + test), P2 done (feature graphic; emulator screenshots in CI), P3 done
  (manifest permissions checked via prebuild, targetSdk 36; Data safety note), P4 done (workflow +
  Hebrew guide).
- Q2 done — Takes/Home no longer parse caption JSON (≈50 MB for 500 long takes); timing test.
  Long scripts were already covered (aligner, teleprompter, scroll model perf tests).
- Q3 done — record screen accessibility audit (ready, countdown, recording); helper shared.
- Q4 done — independent Hebrew copy review, 34 fixes.
- Q5 done — E2E 13 (takes/setup, iOS fix pending CI) and 14 (stale deep links); dark mode and
  large text are covered by the 08 tour, iPad by the store screenshot run.
- M1 done — `docs/marketing/launch-kit.md` (preview video script, landing copy, posts).
