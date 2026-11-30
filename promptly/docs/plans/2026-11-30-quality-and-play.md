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
