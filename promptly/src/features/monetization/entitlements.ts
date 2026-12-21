/**
 * Entitlement model. Pure logic: derives access from a store-agnostic view of
 * RevenueCat CustomerInfo, and decides feature access. No entitlement is ever
 * hardcoded; the only input is what the purchase SDK reports.
 *
 * Product offer:
 *  - Free (DECIDED, founder decision F7, 2026-12-13: "only Voice Follow locks"): everything except
 *    unlimited Voice Follow: scripts, prompter, recording, export without watermark, captions in
 *    every style with word highlighting, SRT, and 10 free Voice Follow takes.
 *  - Pro (monthly/annual): unlimited Voice Follow.
 *  - Lifetime: unlimited Voice Follow permanently.
 * Prices are set in the stores (not here) and still need founder approval.
 * AI allowances (PROVISIONAL, AI is OFF in the launch build): small free quota, monthly allowance on
 * subscriptions, one-time credit grant on lifetime plus optional credit packs. Never "unlimited".
 */

export const ENTITLEMENT_PRO = 'pro';

export const PRODUCT_IDS = {
  monthly: 'promptly_pro_monthly',
  annual: 'promptly_pro_annual',
  lifetime: 'promptly_lifetime',
  credits100: 'promptly_ai_credits_100',
} as const;

export type AccessSource = 'none' | 'subscription' | 'lifetime';

export interface AccessState {
  isPro: boolean;
  source: AccessSource;
  productId: string | null;
  /** ISO date; null for lifetime or free. */
  expiresAt: string | null;
  willRenew: boolean;
  /** True when the store reports a billing problem but access continues. */
  billingIssue: boolean;
  /**
   * Lifetime owners only: a subscription bought earlier is still set to renew (buying Lifetime does
   * not cancel it). The subscription screen keeps "Manage subscription" and says so.
   */
  subscriptionStillRenews?: boolean;
}

export const FREE_ACCESS: AccessState = {
  isPro: false,
  source: 'none',
  productId: null,
  expiresAt: null,
  willRenew: false,
  billingIssue: false,
};

/** Minimal subset of RevenueCat's EntitlementInfo we depend on. */
export interface EntitlementInfoLike {
  isActive: boolean;
  productIdentifier: string;
  expirationDate: string | null;
  willRenew: boolean;
  billingIssueDetectedAt: string | null;
}

export interface CustomerInfoLike {
  entitlements: { active: Record<string, EntitlementInfoLike | undefined> };
  /** Product IDs of non-subscription purchases (lifetime, credit packs). */
  nonSubscriptionProductIds: string[];
  /** Product IDs of subscriptions that are active and set to renew. */
  renewingSubscriptionIds?: string[];
}

const SUBSCRIPTION_PRODUCT_IDS: readonly string[] = [PRODUCT_IDS.monthly, PRODUCT_IDS.annual];

function isLifetimeEntitlement(pro: EntitlementInfoLike, nonSubscriptionProductIds: string[]): boolean {
  if (pro.productIdentifier === PRODUCT_IDS.lifetime) return true;
  if (pro.expirationDate != null) return false;
  // No expiry: a lifetime (or promotional lifetime) grant. A subscription product always reports an
  // expiry, so for one without it only the history can say Lifetime is owned.
  return !SUBSCRIPTION_PRODUCT_IDS.includes(pro.productIdentifier) || nonSubscriptionProductIds.includes(PRODUCT_IDS.lifetime);
}

export function deriveAccess(info: CustomerInfoLike | null): AccessState {
  if (!info) return FREE_ACCESS;
  const pro = info.entitlements.active[ENTITLEMENT_PRO];
  // Lifetime is decided by the active entitlement itself, as the server does. When Lifetime and a
  // subscription both unlock "pro", RevenueCat reports the never-expiring product on the entitlement.
  // The purchase history is only a hint for an entitlement without an expiry: it keeps refunded
  // purchases (the SDK has no refund field), so it never overrides an entitlement that reports a
  // subscription with an expiry date. The lifetime product must be attached to "pro" in RevenueCat.
  if (pro?.isActive && isLifetimeEntitlement(pro, info.nonSubscriptionProductIds)) {
    return {
      isPro: true,
      source: 'lifetime',
      productId: PRODUCT_IDS.lifetime,
      expiresAt: null,
      willRenew: false,
      billingIssue: false,
      subscriptionStillRenews: (info.renewingSubscriptionIds ?? []).some((id) => id !== PRODUCT_IDS.lifetime),
    };
  }
  if (pro?.isActive) {
    return {
      isPro: true,
      source: 'subscription',
      productId: pro.productIdentifier,
      expiresAt: pro.expirationDate,
      willRenew: pro.willRenew,
      billingIssue: pro.billingIssueDetectedAt != null,
    };
  }
  return FREE_ACCESS;
}

/**
 * Features the client checks. Only Voice Follow is gated (F7); `captionWordHighlight` is still asked
 * about by the take and export screens and is always free.
 */
export type Feature = 'voiceFollow' | 'captionWordHighlight';

/**
 * `freeVoiceFollowSessions` is DECIDED (F7, 2026-12-13: 10 free takes, then Pro).
 * The AI values are PROVISIONAL (AI is OFF at launch) — see docs/business/pricing-model.md.
 */
export const LIMITS = {
  freeVoiceFollowSessions: 10,
  freeAiRequestsPerMonth: 5,
  proAiRequestsPerMonth: 150,
  lifetimeAiCreditGrant: 300,
  creditPackSize: 100,
} as const;

export interface UsageState {
  voiceFollowSessionsUsed: number;
}

export type GateResult =
  | { allowed: true; reason?: 'trial'; remaining?: number }
  | { allowed: false; reason: 'pro_required' | 'trial_exhausted' };

/** F7: only Voice Follow locks (after its free trial); every other feature is free. */
const FREE_FEATURES: ReadonlySet<Feature> = new Set<Feature>(['captionWordHighlight']);

export function checkFeature(feature: Feature, access: AccessState, usage: UsageState): GateResult {
  if (access.isPro) return { allowed: true };
  if (FREE_FEATURES.has(feature)) return { allowed: true };
  if (feature === 'voiceFollow') {
    const remaining = LIMITS.freeVoiceFollowSessions - usage.voiceFollowSessionsUsed;
    return remaining > 0
      ? { allowed: true, reason: 'trial', remaining }
      : { allowed: false, reason: 'trial_exhausted' };
  }
  return { allowed: false, reason: 'pro_required' };
}

/** What the paywall should offer, avoiding overlapping purchases. */
export interface PaywallPlan {
  showSubscriptions: boolean;
  showLifetime: boolean;
  /** Message key explaining why options are hidden or what to do next. */
  noticeKey: string | null;
}

export function paywallPlan(access: AccessState): PaywallPlan {
  if (access.source === 'lifetime') {
    return { showSubscriptions: false, showLifetime: false, noticeKey: 'paywall.notice.ownsLifetime' };
  }
  if (access.source === 'subscription') {
    // Upgrading to lifetime is allowed, but the store will not cancel the
    // subscription automatically — tell the user before they buy. With auto-renew already off
    // nothing will charge again, so say nothing. An unknown renewal state still warns: a missed
    // warning could cost the user money.
    const stillRenews = access.willRenew !== false;
    return {
      showSubscriptions: false,
      showLifetime: true,
      noticeKey: stillRenews ? 'paywall.notice.cancelSubAfterLifetime' : null,
    };
  }
  return { showSubscriptions: true, showLifetime: true, noticeKey: null };
}

/**
 * Whole-percent saving of the yearly plan over twelve monthly payments, from the store's own regular
 * prices (same storefront, so the same currency). Rounded down so the claim is never overstated;
 * null when either price is missing or the saving is too small to mention.
 */
export function annualSavingsPercent(monthlyPrice: number | null | undefined, annualPrice: number | null | undefined): number | null {
  if (!monthlyPrice || !annualPrice || !(monthlyPrice > 0) || !(annualPrice > 0)) return null;
  const pct = Math.floor((1 - annualPrice / (monthlyPrice * 12)) * 100 + 1e-9);
  return pct >= 5 && pct < 100 ? pct : null;
}

/** Monthly AI allowance for the client UI; the server is the source of truth. */
export function monthlyAiAllowance(access: AccessState): number {
  if (access.source === 'subscription') return LIMITS.proAiRequestsPerMonth;
  if (access.source === 'lifetime') return 0; // lifetime uses its one-time credit grant + packs
  return LIMITS.freeAiRequestsPerMonth;
}
