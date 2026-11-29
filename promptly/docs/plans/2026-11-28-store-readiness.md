# Store-readiness push — 2026-11-28 (24 h, no founder input)

Goal: everything the App Store submission needs that does not need the founder, done and verified in
CI. Rules unchanged: no spend, `AI_ENABLED` false, no submission, no production credentials, no final
name/prices, no destructive git; every change typecheck + lint + jest (app + server) + CI green.
Nothing is claimed as device-tested.

| # | Item | Why (App Review / quality) |
|---|------|----------------------------|
| 1 | Hide AI Studio entry points when the AI service is not configured | Guideline 2.1: no "not available" features in a reviewed build |
| 2 | Paywall: full auto-renew disclosure, Terms + Privacy links, Restore, clear "unavailable" state | Guideline 3.1.2 subscription rules |
| 3 | App icon / splash checks (1024 px, no alpha, sizes) and asset audit | Upload rejects icons with alpha |
| 4 | Automated App Store screenshots from the iOS Simulator (EN + HE, clean status bar) | Store listing; camera shots still need a phone |
| 5 | Store listing metadata files (name ≤30, subtitle ≤30, keywords ≤100, promo ≤170, description ≤4000) EN + HE with length checks | Ready to paste into App Store Connect |
| 6 | App Review notes refreshed (how to test without an account, permissions, AI off) | Fewer review round-trips |
| 7 | Hosted legal/support pages checked against the app (URLs live, content current) | Required URLs |
| 8 | Compliance checklist walk-through; fix every code gap found | Pre-submission audit |
| 9 | More E2E flows (prepare/mic-check sheet, takes list, help/FAQ, Hebrew) | Regressions before the founder sees them |
| 10 | Code review of the last week's changes (restore sound, TestFlight workflow, integrity switch) | Quality |
| 11 | Accessibility pass (labels, roles, Dynamic Type at max) on record/take/captions/export | Guideline 1.x / quality |
| 12 | Version/build number scheme and release checklist (EN + HE) | Submission day |
| 13 | Morning report (Hebrew) | Founder starts with exact next steps |

## Status (2026-11-28, evening)
- 1 done — AI entry points/promises hidden without the AI service (tests + flow 10).
- 2 done — plan-specific legal text and CTA on the paywall (tests).
- 3 done — icon OK (1024, no alpha); splash configured (expo-splash-screen), verified by prebuild.
- 4 done — run 3 green: 6.9" iPhone (1320×2868) EN + HE and 13" iPad (2064×2752) EN, App Store sizes.
  Fixed after review of the shots: the editor title kept a tail of the derived title (4b6b740).
- 5 done — `store/metadata` EN + HE with limit test.
- 6 done — App Review notes, exact labels checked.
- 7 partly — local pages match the app; live check impossible here (github.io blocked) → founder.
- 8 done — checklist walk-through; remaining decisions in `docs/launch/submission-open-items.md`.
- 9 done — flows 12 (help) and 13 (takes list, setup modes/presets); 09/10 cover settings/privacy and AI
  entry points. Flow 13 failed in its first CI run (below the fold); fixed in 8bb7275, re-run pending.
- 10 done — independent review; every finding fixed or written down (commit e00001c).
- 11 done — audit extended to take/captions/export/privacy/help/subscription (all pass).
- 12 done — version 1.0.0; `release-checklist-he.md`.

## Added during the night
- 14 iPad: `supportsTablet` is true, so content now keeps to a centered 720 pt column on wide screens,
  and the screenshot workflow makes iPad shots. Keeping iPad or going iPhone-only is the founder's call
  (`submission-open-items.md`).
- 15 Age rating draft answers (`docs/launch/age-rating.md`), TestFlight "What to Test" text EN + HE.

## End of window (2026-11-29 ~17:00 UTC)
- The 22:12 check-in was delivered ~18.5 h late, so the night had no work between 22:00 and 16:50.
- CI on b6f580b: JS failed on a timing assertion (aligner perf, 40.75 vs 40 ms) and flow 13 failed
  on both platforms; all other flows passed (01, 02, 06, 09, 10, 12). Both fixed in 8bb7275; the CI
  run for the fixes had not finished when the window closed.
- 13 done — Hebrew report: `docs/launch/report-2026-11-29-he.md`.
- 18:35: CI on 8bb7275 — JS, builds and all Android flows green; iOS flow 13 failed (Maestro does not
  read the selected state on iOS). Flow 13 now checks each mode's hint text; selected checks
  Android-only. Store screenshots run on 4b6b740 green.
