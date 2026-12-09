# Paywall copy variants (draft 2026-12-09, not switched on)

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
- **EN:** "Promptly Pro" / "Record with confidence, every time." Benefits: Unlimited Voice Follow · All
  caption styles + word highlighting · Advanced display and recording options.

## A. Outcome first
- **EN:** "Get it in one take" / "The script follows your voice, so you stop restarting."
  Benefits order: Unlimited Voice Follow first.
- **HE:** "בטייק אחד" / "התסריט עוקב אחרי הקול שלכם, כך שלא צריך להתחיל מחדש."

## B. Captions first (for people who arrive from a caption trigger)
- **EN:** "Captions that match your words" / "Every caption style, with the active word highlighted."
  Benefits order: caption styles first.
- **HE:** "כתוביות שתואמות למילים שלכם" / "כל סגנונות הכתוביות, עם הדגשה של המילה שנאמרת."
- Note: the paywall already shows a trigger-specific subtitle (`paywall.trigger.*`), so this variant
  only matters for the general entry point.

## C. Calm and plain
- **EN:** "Pro, when you need it" / "Everything in the free plan, plus unlimited Voice Follow and all
  caption styles."
- **HE:** "Pro, כשצריך" / "כל מה שיש בתוכנית החינמית, ועוד מעקב קולי בלי הגבלה וכל סגנונות הכתוביות."

## How it would be switched on (not built)
1. Add a `variant` key to the RevenueCat Offering's metadata (no app update needed to change it later).
2. The paywall reads `offerings.current.metadata.variant` and picks the matching strings, falling back
   to the control on anything unknown.
3. Add the strings to all 7 dictionaries, and a `variant` field to `paywall_viewed` / `purchase_*`
   events (no user content).
4. Judge by revenue per paywall view over a fixed period; decide the period before starting.
