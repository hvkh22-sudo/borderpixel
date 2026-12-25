# In-app purchases: paste-ready texts for App Store Connect

For the founder. Copy each cell as it is into the product's "Localization" section.
Limits: display name 2 to 30 characters, description at most 45 (checked by
`scripts/__tests__/inAppPurchaseTexts.test.js`; "Chars" is the count of the text to its left).

The es, pt-BR, fr, de and ar texts are machine translations, native review pending (F15): have them
checked before pasting. The languages are the listing's own folders (`store/metadata/`), so Spanish is
es-MX. In 1.0, Pro gives unlimited Voice Follow and nothing else (free: 10 Voice Follow takes), so
do not add other promises to these texts.

## Order of steps

1. **Business: the Paid Apps Agreement, with tax and bank details, must be Active.** Until then the
   products cannot be bought, not even as a test.
2. **Subscriptions:** create one subscription group and add its localizations (table below). Without a
   localized group name its products stay in "Missing Metadata".
3. In that group create the monthly and the yearly subscription. They give the same thing, so put
   both on the same subscription level.
4. **In-App Purchases:** create the lifetime product as Non-consumable.
5. For each of the three: set availability and price (price: the founder decides), add the
   localizations, and add the review screenshot.
6. **RevenueCat:** add the App Store In-App Purchase key (App Store Connect → Users and Access →
   Integrations → In-App Purchase; it is not the App Store Connect API key). Import the three products,
   attach all three to the entitlement `pro`, and in one Offering add the packages `$rc_monthly`,
   `$rc_annual` and `$rc_lifetime`. Mark that Offering **Current**. Details (Hebrew):
   `docs/launch/revenuecat-setup-he.md`.
7. Test a purchase and Restore in a TestFlight build.
8. **Submit with the app version.** The first purchases must go together with a new version: on the
   version page, under "In-App Purchases and Subscriptions", select **all three**, then submit.

## Review screenshot (each product)

A screenshot of the app's upgrade screen (the Pro screen), showing the plans and the buy button. Only
App Review sees it. Without it a product stays in "Missing Metadata", and the plans can only appear on
the screen once the products exist, so do it in two rounds:

1. **Now:** a screenshot of the Pro screen from the first TestFlight build, even if it says that
   purchases are not available.
2. **Before submitting:** replace it with the same screen from the build that is submitted, showing the
   three plans with prices.

An image can be replaced later but not removed, so never upload one with private content.

## Subscription group

Reference name (only you see it): `Pro`. Leave the app name option of the group localization on
"Use App Name", so a rename of the app needs no change here.

| Language | Display name | Chars |
|---|---|---|
| `en-US` (English (U.S.)) | Pro | 3 |
| `he` (Hebrew) | Pro | 3 |
| `es-MX` (Spanish (Mexico)) | Pro | 3 |
| `pt-BR` (Portuguese (Brazil)) | Pro | 3 |
| `fr-FR` (French) | Pro | 3 |
| `de-DE` (German) | Pro | 3 |
| `ar-SA` (Arabic) | Pro | 3 |

## Monthly subscription

- Reference name: `Pro Monthly`
- Product ID: `promptly_pro_monthly` (cannot be changed or reused later)
- Type: Auto-renewable subscription (in the group)
- Duration: 1 month
- RevenueCat: package `$rc_monthly`, entitlement `pro`
- Price: the founder decides

| Language | Display name | Chars | Description | Chars |
|---|---|---|---|---|
| `en-US` (English (U.S.)) | Pro Monthly | 11 | Unlimited Voice Follow, billed monthly | 38 |
| `he` (Hebrew) | Pro חודשי | 9 | מעקב קולי ללא הגבלה, בחיוב חודשי | 32 |
| `es-MX` (Spanish (Mexico)) | Pro mensual | 11 | Seguimiento de voz ilimitado, pago mensual | 42 |
| `pt-BR` (Portuguese (Brazil)) | Pro mensal | 10 | Rolagem por voz ilimitada, cobrança mensal | 42 |
| `fr-FR` (French) | Pro mensuel | 11 | Suivi vocal illimité, facturé chaque mois | 41 |
| `de-DE` (German) | Pro monatlich | 13 | Unbegrenztes Stimm-Tracking, monatlich | 38 |
| `ar-SA` (Arabic) | Pro شهري | 8 | متابعة صوتية غير محدودة، بدفع شهري | 34 |

## Yearly subscription

- Reference name: `Pro Yearly`
- Product ID: `promptly_pro_annual` (cannot be changed or reused later)
- Type: Auto-renewable subscription (in the group)
- Duration: 1 year
- RevenueCat: package `$rc_annual`, entitlement `pro`
- Price: the founder decides

| Language | Display name | Chars | Description | Chars |
|---|---|---|---|---|
| `en-US` (English (U.S.)) | Pro Yearly | 10 | Unlimited Voice Follow, billed yearly | 37 |
| `he` (Hebrew) | Pro שנתי | 8 | מעקב קולי ללא הגבלה, בחיוב שנתי | 31 |
| `es-MX` (Spanish (Mexico)) | Pro anual | 9 | Seguimiento de voz ilimitado, pago anual | 40 |
| `pt-BR` (Portuguese (Brazil)) | Pro anual | 9 | Rolagem por voz ilimitada, cobrança anual | 41 |
| `fr-FR` (French) | Pro annuel | 10 | Suivi vocal illimité, facturé chaque année | 42 |
| `de-DE` (German) | Pro jährlich | 12 | Unbegrenztes Stimm-Tracking, jährlich | 37 |
| `ar-SA` (Arabic) | Pro سنوي | 8 | متابعة صوتية غير محدودة، بدفع سنوي | 34 |

## Lifetime purchase

- Reference name: `Pro Lifetime`
- Product ID: `promptly_lifetime` (cannot be changed or reused later)
- Type: Non-consumable (not in the group)
- Duration: none (bought once)
- RevenueCat: package `$rc_lifetime`, entitlement `pro`
- Price: the founder decides

| Language | Display name | Chars | Description | Chars |
|---|---|---|---|---|
| `en-US` (English (U.S.)) | Pro Lifetime | 12 | Unlimited Voice Follow, one-time purchase | 41 |
| `he` (Hebrew) | Pro לכל החיים | 13 | מעקב קולי ללא הגבלה, ברכישה חד-פעמית | 36 |
| `es-MX` (Spanish (Mexico)) | Pro de por vida | 15 | Seguimiento de voz ilimitado, pago único | 40 |
| `pt-BR` (Portuguese (Brazil)) | Pro vitalício | 13 | Rolagem por voz ilimitada, pagamento único | 42 |
| `fr-FR` (French) | Pro à vie | 9 | Suivi vocal illimité, achat unique | 34 |
| `de-DE` (German) | Pro Lifetime | 12 | Unbegrenztes Stimm-Tracking, einmalig | 37 |
| `ar-SA` (Arabic) | Pro مدى الحياة | 14 | متابعة صوتية غير محدودة، دفعة واحدة | 35 |
