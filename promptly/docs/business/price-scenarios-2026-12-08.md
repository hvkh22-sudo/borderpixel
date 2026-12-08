# Price scenarios with revenue estimates (2026-12-08)

> **Proposal only.** Final prices need founder approval. Every number below comes from the stated
> assumptions. These are **projections, not results**. There is no real conversion data yet, and the
> conversion rates that drive the comparison are guesses.
> To reproduce: `python3 scripts/business/price_scenarios.py`.

## The three scenarios

| | A: current proposal | B: value | C: premium |
|---|---|---|---|
| Monthly | $6.99 | $4.99 | $8.99 |
| Annual | $34.99 | $29.99 | $44.99 |
| Lifetime | $59.99 | $49.99 | $79.99 |
| Lifetime ÷ annual | 1.71× | 1.67× | 1.78× |
| Net per sale after 15 % store fee (monthly / annual / lifetime) | $5.94 / $29.74 / $50.99 | $4.24 / $25.49 / $42.49 | $7.64 / $38.24 / $67.99 |
| Assumed install → paid conversion | 3.0 % | 3.6 % (+20 %) | 2.4 % (−20 %) |
| Market reference | Norton Five was $34.99/yr in October | Matches Norton Five's current US listing, $29.99/yr (2026-12-05 scan) | Below Teleprompter.com's $89.99/yr; above the closest app |

The paid mix is the same in all three scenarios: 35 % monthly, 50 % annual, 15 % lifetime (from
`unit-economics.md`, base).

## Model (all assumptions)

- One new cohort of installs every month for 12 months. Install volume follows `unit-economics.md`:
  2,000 a month (conservative), 10,000 a month (base), 40,000 a month (optimistic).
- Monthly subscribers churn 10 % a month. Annual subscribers have no renewal inside year 1. Lifetime is
  paid once.
- Cash view: annual and lifetime are counted in the month of purchase. Refunds are 3 %. The store fee is
  15 % (Small Business Program / Play). RevenueCat takes 1 % of revenue above $2.5k a month.
- Not included: AI cost (AI is off; see `ai-unit-economics.md`), taxes, marketing spend, trials.

## Results: first 12 months, net of store fees and refunds

| Installs / month | A: current | B: value | C: premium |
|---|---|---|---|
| 2,000 | $22.4k (720 payers) | $21.8k (864) | $23.3k (576) |
| 10,000 | **$111.1k** (3,600) | $107.8k (4,320) | $115.3k (2,880) |
| 40,000 | $443.6k (14,400) | $430.4k (17,280) | $460.3k (11,520) |
| Month-12 net revenue, base | $10.8k | $10.3k | $11.2k |

**Break-even conversion versus A (base, 12-month cash):**
- B must convert **≥ 3.71 %**, i.e. +24 % more payers than A, to earn as much.
- C must convert **≥ 2.31 %**, i.e. it can lose up to 23 % of A's payers and still earn as much.

## What this means

1. **Under these assumptions the three scenarios are within ±4 % of each other.** The price level
   matters less than the conversion rate and install volume. Neither is known yet.
2. **C is the safer bet on revenue per payer.** It survives a 23 % conversion drop. **B grows the
   payer base**, which helps reviews, word of mouth and future upsells, but it has to beat A's
   conversion by about a quarter.
3. **The decision needs real data.** The proposal: launch at one price, then run a price test after a
   few weeks with RevenueCat Offerings (two offerings, random assignment). Pick the winner by
   **revenue per install**, not by conversion.
4. **Lifetime at 1.7× annual is cheap compared with the category.** Every lifetime sale gives up all
   renewals. If renewals turn out strong, raise lifetime first (for example $79.99 with A's
   subscriptions).

## Not in this model (could change the conclusion)

- Year-2 annual renewals. These favour plans with a higher annual price.
- Free-trial effects (a trial raises conversion and adds charge disputes).
- Regional pricing. Store price tiers change local prices, for example Israel (ILS) and India.
- How a lower price affects store ranking or reviews.

Founder decision needed: the launch price set, and whether to run the price test.
