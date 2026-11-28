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
