# Paywall copy variants (draft 2026-12-09, not switched on; updated 2026-12-13 for F7)

These are copy-only alternatives for a later paywall test. **Nothing here is in the app.** The current
copy (`paywall.*` in `src/localization/en.ts`) stays the control. A test needs founder approval and
enough installs to read (see the Day 14 row in `docs/launch/launch-plan-2-weeks-2026-12-08.md`).

## Rules every variant follows
- Promise only what the 1.0.0 build does: no AI (it is off), and no burn-in while that flag is off.
- Prices, savings and per-month figures come only from the store (`priceString`, `pricePerMonthString`,
  `annualSavingsPercent`). No number is written into the copy.
- The legal line next to the button stays as it is (Guideline 3.1.2); variants change the headline,
  subtitle and benefit order only.
- Hebrew uses plural forms and never genders the reader; "הקלטה", not "צילום".

## Control (today)
- **EN:** "Promptly Pro" / "Record with confidence, every time." Benefit in the 1.0 build: Unlimited
  Voice Follow (`paywall.benefit1`, shown only where the device supports Voice Follow). The AI benefit
  (`paywall.benefit3` / `benefitLifetimeAi`) shows only in a build with the AI service on.
- Removed by F7 (2026-12-13): "All caption styles + word highlighting" (free for everyone) and
  "Advanced display and recording options" (never gated; `storeClaims` flags it as a claim no build backs).

## A. Outcome first
- **EN:** "Get it in one take" / "The script follows your voice, so you stop restarting."
  Benefits order: Unlimited Voice Follow first.
- **HE:** "בטייק אחד" / "התסריט עוקב אחרי הקול שלכם, כך שלא צריך להתחיל מחדש."

## B. Captions first: WITHDRAWN (F7, 2026-12-13)
Caption styles and word highlighting are free, and no caption trigger opens the paywall any more
(`KNOWN_TRIGGERS` in `src/app/paywall.tsx`), so a variant selling them would promise nothing Pro adds.
Kept only as a record; do not test it.

## C. Calm and plain
- **EN:** "Pro, when you need it" / "Everything in the free plan, plus unlimited Voice Follow."
- **HE:** "Pro, כשצריך" / "כל מה שיש בתוכנית החינמית, ועוד מעקב קולי בלי הגבלה."

## How it would be switched on (not built)
1. Add a `variant` key to the RevenueCat Offering's metadata (no app update needed to change it later).
2. The paywall reads `offerings.current.metadata.variant` and picks the matching strings, falling back
   to the control on anything unknown.
3. Add the strings to all 7 dictionaries, and a `variant` field to `paywall_viewed` / `purchase_*`
   events (no user content).
4. Judge by revenue per paywall view over a fixed period; decide the period before starting.
