# Pricing model

> Everything here is a **proposal**. Final prices, allowances and product activation require founder approval.
> Research basis: `docs/research/pricing-research.md`.

## Offer structure

| | Free | Pro Monthly | Pro Annual | Lifetime |
|---|---|---|---|---|
| Price (USD, proposed) | $0 | $6.99 | $34.99 | $59.99 (launch) |
| Scripts, editor, library | Unlimited | Unlimited | Unlimited | Unlimited |
| Manual + timed prompter, display settings | ✓ | ✓ | ✓ | ✓ |
| 1080p recording, export, **no watermark** | ✓ | ✓ | ✓ | ✓ |
| On-device captions, SRT, burn-in (where the build has it) | ✓ | ✓ | ✓ | ✓ |
| All caption styles + word highlighting (F7, 2026-12-13) | ✓ | ✓ | ✓ | ✓ |
| Voice Follow | 10 free takes (founder decision 2026-12-13; was 3) | Unlimited | Unlimited | Unlimited (on-device, permanent) |
| AI Script Studio | 5 / month | 150 / month* | 150 / month* | 300 one-time credits + optional packs |
| Future on-device Pro features | — | ✓ | ✓ | ✓ |
| Future cloud-dependent features | — | Included per plan terms | Included per plan terms | **Not included** unless stated at purchase |

\* See `ai-unit-economics.md` §3: allowance depends on the model decision.

### Launch build 1.0 (what the store build gives, B92)

The table above is the full offer. The 1.0 store build (EAS profiles `production`, `testflight` and
`play` set no env, see `eas.json`) turns two rows off for everyone, so Pro in 1.0 is **unlimited
Voice Follow and nothing else**. Every ✓ below traces to a gate in the code:

| | Free | Pro | Gate |
|---|---|---|---|
| Scripts, prompter, 1080p recording, export without watermark | ✓ | ✓ | No gate (nothing calls `checkFeature` for them) |
| On-device captions, edit, SRT export | ✓ | ✓ | No gate; captions flag on by default (`src/services/config.ts`) |
| Captions inside the video (burn-in) | — | — | `config.burnIn` needs `EXPO_PUBLIC_FLAG_BURN_IN=on` (`src/services/config.ts:59`); unset in the store profiles |
| Caption styles, word highlighting | — (no visible effect) | — (no visible effect) | They style the burned-in video only; free when burn-in returns (`FREE_FEATURES`, `entitlements.ts:120`) |
| Voice Follow | 10 takes | Unlimited | `checkFeature('voiceFollow')` and `LIMITS.freeVoiceFollowSessions` (`entitlements.ts:104,122-133`) |
| AI Script Studio | — | — | Needs `EXPO_PUBLIC_AI_BASE_URL` (`config.ts:33`, unset in the store profiles) and `AI_ENABLED=true` on the server (off; founder approval) |

The AI allowances (5 / 150 / 300 credits) and the lifetime AI wording below apply only to a later build
that turns the AI service on; the paywall and store copy of 1.0 do not mention them (`aiAvailable()`
hides them, `scripts/storeClaims.js` checks the store texts).

Implementation: `src/features/monetization/entitlements.ts` (client gates) and `server/src/handler.ts`
(server-enforced AI quota). Product IDs: `promptly_pro_monthly`, `promptly_pro_annual`,
`promptly_lifetime` (non-consumable), `promptly_ai_credits_100` (consumable credit pack). One RevenueCat
entitlement: `pro`, attached to all three products (monthly, annual **and lifetime** — the app grants Pro only from the active entitlement, so a lifetime product left out of it would not unlock Pro).

## Why this shape
- The free tier delivers the full core loop (write → record → caption → export) without a watermark —
  the most common complaint category in competitor reviews is unfair paywalls/watermarks.
- Pro value is the hardest-to-build capability: unlimited Voice Follow (plus the AI allowance once the
  AI service is on). Founder decision F7 (2026-12-13): "only Voice Follow locks; everything else free".
  Caption styles and word highlighting are free in every build, also when burn-in returns, so Pro is
  sold everywhere (paywall, export upgrade note, store copy) as unlimited Voice Follow.
- Annual is the anchor (parity with the category leader at $34.99). Monthly is the flexible option.
- Lifetime is a differentiator vs. major competitors, bounded to on-device features + a fixed AI grant.
- No weekly plan; trials (if any) must show the charge date clearly.

## Lifetime purchase terms (draft wording for the paywall/store listing)
"Lifetime unlocks all current and future **on-device** Pro features of Promptly, permanently, plus 300 AI
Script Studio credits. Additional AI credits are available as optional purchases. Cloud-based features
that are introduced later may require a subscription." — needs legal review before use.

## Open questions for the founder
1. Approve $6.99 / $34.99 / $59.99 or test $7.99 monthly / $79.99 lifetime (research suggests lifetime is
   only 1.7× annual).
2. Free trial for annual (e.g. 7 days) — yes/no.
3. AI model decision (affects the Pro allowance).
