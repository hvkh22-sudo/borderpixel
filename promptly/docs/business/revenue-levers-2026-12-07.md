# Revenue levers — review of 2026-12-07

Scope: what in the app itself decides how many users pay, read from the code (not from users: there
are none yet). Prices, trial length and the analytics provider are founder decisions; nothing here
sets them. Related: `pricing-model.md`, `ai-unit-economics.md`, `../research/pricing-research.md`.

## What the app does today
- Free tier (updated 2026-12-13, F7): everything except unlimited Voice Follow: scripts, manual and
  timed prompter, recording, export, captions with every style; **10 Voice Follow takes** (was 3;
  `LIMITS` and `checkFeature` in `src/features/monetization/entitlements.ts`). The 1.0 store build has
  burn-in and AI off for everyone (`pricing-model.md`, "Launch build 1.0").
- The paywall opens when a free user has used the Voice Follow takes (prepare, record), from the
  one-time upgrade note after the first export (`trigger=firstExport`, `src/app/export/[id].tsx`), or
  from Settings › Subscription. Caption styles no longer open it (F7); the AI quota would, in a build
  with AI on. **Home never offers Pro.**
- Plans come from the RevenueCat offering (monthly, yearly, lifetime); prices are the store's.
- Analytics: the event list exists (`src/services/analytics.ts`) but **no provider is connected**, so
  no funnel can be measured yet. RevenueCat's own dashboard will show purchases, trials and renewals.

## Done on 2026-12-07 (implemented and unit-tested; not seen on a device)
1. The yearly plan shows "Save N%" from the store's own monthly and yearly prices (rounded down;
   "Best value" when it cannot be computed) and its per-month equivalent under the price. The legal
   line still states the billed yearly amount.
2. Funnel events `purchase_started` and `purchase_failed` (product + reason, no personal data), next
   to the existing `paywall_viewed`, `purchase_completed` and `purchase_restored`.

## Ranked levers (recommendation, effort, what is needed)
| # | Lever | Why it matters | Effort | Needs |
|---|---|---|---|---|
| 1 | **Connect an analytics provider** (or start with RevenueCat charts only) | Without it, nothing below can be measured or tuned | S | Founder: provider choice; privacy labels change |
| 2 | **Free trial on the yearly plan** (store-side intro offer) + paywall shows "N days free, then …" and the button says "Start free trial" | Trials are the usual way creator apps convert; the paywall must state trial terms clearly when one exists | S, but **not built**: no code reads `introPrice` yet (grep 2026-12-13 finds none), so a store-side trial today would show no trial terms on the paywall | Code: read `product.introPrice` and show its terms by the button; founder: trial length; trial wording is a legal representation |
| 3 | ~~A calm upgrade moment after the first successful export~~ **DONE** (2026-12-09): one card on the export result after the first export, opening the paywall with `trigger=firstExport` (`src/app/export/[id].tsx`, `export-upgrade-open`) | The user has just seen the product work | — | Not seen on a device |
| 4 | ~~Ask for a store rating after successful exports~~ **DONE** (2026-12-09): `noteExportForReview` (`src/services/storeReview.ts`, limits in `src/features/monetization/reviewPrompt.ts`, `expo-store-review`) | Ratings drive store ranking and conversion of store visitors | — | The OS dialog has not been seen on a device |
| 5 | Free-tier export watermark ("Made with …"), removable with Pro | Common in the category; doubles as free marketing | M | Founder: brand and scope; needs the final name |
| 6 | Per-country prices (store price tiers) | Israel and other markets differ from US pricing | S (store console) | Founder: prices |
| 7 | Win-back: when a subscription lapses, Home shows what Pro features they used | Recovers churned subscribers | M | Analytics first (1) |

## Not recommended now
- Unlimited AI on lifetime (already excluded: worst-case cost is unbounded).
- Hard paywall before the first recording: the first take must be free to show the product working.
