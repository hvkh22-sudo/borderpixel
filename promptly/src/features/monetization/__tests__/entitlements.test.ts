import {
  CustomerInfoLike,
  FREE_ACCESS,
  type Feature,
  LIMITS,
  PRODUCT_IDS,
  annualSavingsPercent,
  checkFeature,
  deriveAccess,
  monthlyAiAllowance,
  paywallPlan,
} from '../entitlements';

// What RevenueCat reports on the "pro" entitlement for a Lifetime owner: when Lifetime and a
// subscription both unlock it, the entitlement names the never-expiring product.
const LIFETIME_ENTITLEMENT = { productIdentifier: PRODUCT_IDS.lifetime, expirationDate: null };

function info(partial: Partial<CustomerInfoLike> & { pro?: Partial<NonNullable<CustomerInfoLike['entitlements']['active']['pro']>> }): CustomerInfoLike {
  return {
    entitlements: {
      active: partial.pro
        ? {
            pro: {
              isActive: true,
              productIdentifier: PRODUCT_IDS.monthly,
              expirationDate: '2026-11-20T00:00:00Z',
              willRenew: true,
              billingIssueDetectedAt: null,
              ...partial.pro,
            },
          }
        : {},
    },
    nonSubscriptionProductIds: partial.nonSubscriptionProductIds ?? [],
    renewingSubscriptionIds: partial.renewingSubscriptionIds,
  };
}

describe('deriveAccess', () => {
  it('is free without customer info or entitlements', () => {
    expect(deriveAccess(null)).toEqual(FREE_ACCESS);
    expect(deriveAccess(info({}))).toEqual(FREE_ACCESS);
  });

  it('grants subscription access', () => {
    const a = deriveAccess(info({ pro: {} }));
    expect(a).toMatchObject({ isPro: true, source: 'subscription', willRenew: true });
  });

  it('reports cancelled-but-active and billing issues', () => {
    const a = deriveAccess(info({ pro: { willRenew: false, billingIssueDetectedAt: '2026-10-01T00:00:00Z' } }));
    expect(a).toMatchObject({ isPro: true, willRenew: false, billingIssue: true });
  });

  it('expired/refunded entitlement (not in active) is free', () => {
    expect(deriveAccess(info({ pro: { isActive: false } })).isPro).toBe(false);
  });

  it('lifetime wins over an active subscription', () => {
    // A subscription that also unlocks "pro" is still renewing, but RevenueCat reports the lifetime
    // product (no expiry) on the entitlement.
    const a = deriveAccess(info({ pro: LIFETIME_ENTITLEMENT, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime], renewingSubscriptionIds: [PRODUCT_IDS.monthly] }));
    expect(a).toMatchObject({ isPro: true, source: 'lifetime', expiresAt: null, subscriptionStillRenews: true });
  });

  // Bug hunt 2026-12-21: the purchase history keeps a refunded Lifetime (the SDK has no refund field),
  // so a refunded Lifetime owner who then subscribed was shown as owning Lifetime.
  it('a refunded lifetime in the history does not turn an active subscription into lifetime', () => {
    const a = deriveAccess(
      info({ pro: { productIdentifier: PRODUCT_IDS.monthly }, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime], renewingSubscriptionIds: [PRODUCT_IDS.monthly] }),
    );
    expect(a).toEqual({
      isPro: true,
      source: 'subscription',
      productId: PRODUCT_IDS.monthly,
      expiresAt: '2026-11-20T00:00:00Z',
      willRenew: true,
      billingIssue: false,
    });
    expect(a.subscriptionStillRenews).toBeUndefined();
    expect(paywallPlan(a).noticeKey).toBe('paywall.notice.cancelSubAfterLifetime');
  });

  it('an entitlement without an expiry is lifetime (a lifetime grant), with the history as a hint', () => {
    expect(deriveAccess(info({ pro: { productIdentifier: 'rc_promo_pro_lifetime', expirationDate: null } })).source).toBe('lifetime');
    expect(deriveAccess(info({ pro: { expirationDate: null }, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] })).source).toBe('lifetime');
  });

  it('a refunded lifetime purchase still in the history does not grant Pro', () => {
    expect(deriveAccess(info({ nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] })).isPro).toBe(false);
  });

  it('credit packs alone do not grant Pro', () => {
    expect(deriveAccess(info({ nonSubscriptionProductIds: [PRODUCT_IDS.credits100] })).isPro).toBe(false);
  });
});

describe('checkFeature', () => {
  const free = FREE_ACCESS;
  const pro = deriveAccess(info({ pro: {} }));

  it('free users keep core value', () => {
    expect(checkFeature('captionWordHighlight', free, { voiceFollowSessionsUsed: 0 }).allowed).toBe(true);
  });

  it('voice follow trial counts down then requires Pro', () => {
    expect(checkFeature('voiceFollow', free, { voiceFollowSessionsUsed: 0 })).toEqual({
      allowed: true,
      reason: 'trial',
      remaining: LIMITS.freeVoiceFollowSessions,
    });
    expect(checkFeature('voiceFollow', free, { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions })).toEqual({
      allowed: false,
      reason: 'trial_exhausted',
    });
  });

  // Founder decision F7 (2026-12-13): only Voice Follow locks; everything else is free.
  it('gates only Voice Follow: every other feature is free, caption styles and word highlight included', () => {
    // `satisfies` makes this list exhaustive: a new Feature fails to compile until it is listed here.
    const others = { captionWordHighlight: true } satisfies Record<Exclude<Feature, 'voiceFollow'>, true>;
    for (const f of Object.keys(others) as Exclude<Feature, 'voiceFollow'>[]) {
      expect(checkFeature(f, free, { voiceFollowSessionsUsed: 999 })).toEqual({ allowed: true });
      expect(checkFeature(f, pro, { voiceFollowSessionsUsed: 999 })).toEqual({ allowed: true });
    }
  });
});

describe('paywallPlan', () => {
  it('prevents overlapping purchases', () => {
    expect(paywallPlan(FREE_ACCESS)).toMatchObject({ showSubscriptions: true, showLifetime: true });
    const sub = deriveAccess(info({ pro: {} }));
    expect(paywallPlan(sub)).toMatchObject({ showSubscriptions: false, showLifetime: true });
    const life = deriveAccess(info({ pro: { productIdentifier: PRODUCT_IDS.lifetime, expirationDate: null }, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] }));
    expect(paywallPlan(life)).toMatchObject({ showSubscriptions: false, showLifetime: false });
  });

  it('warns about the still-renewing subscription only when it renews', () => {
    const renewing = deriveAccess(info({ pro: { willRenew: true } }));
    expect(paywallPlan(renewing)).toEqual({ showSubscriptions: false, showLifetime: true, noticeKey: 'paywall.notice.cancelSubAfterLifetime' });
    // Auto-renew already off: nothing will charge again, so no cancel warning (Settings says "Ends").
    const ending = deriveAccess(info({ pro: { willRenew: false } }));
    expect(paywallPlan(ending)).toEqual({ showSubscriptions: false, showLifetime: true, noticeKey: null });
    // Renewal state unknown: keep warning, a missed warning could cost money.
    const unknown = { ...renewing, willRenew: undefined as unknown as boolean };
    expect(paywallPlan(unknown).noticeKey).toBe('paywall.notice.cancelSubAfterLifetime');
  });

  it('AI allowance per plan', () => {
    expect(monthlyAiAllowance(FREE_ACCESS)).toBe(LIMITS.freeAiRequestsPerMonth);
    expect(monthlyAiAllowance(deriveAccess(info({ pro: {} })))).toBe(LIMITS.proAiRequestsPerMonth);
  });
});

describe('annualSavingsPercent', () => {
  const { annualSavingsPercent } = require('../entitlements') as typeof import('../entitlements');
  it('rounds the saving down so it is never overstated', () => {
    expect(annualSavingsPercent(4.99, 29.99)).toBe(49);
    expect(annualSavingsPercent(10, 60)).toBe(50);
  });
  it('says nothing when a price is missing, invalid or the saving is tiny or negative', () => {
    expect(annualSavingsPercent(null, 29.99)).toBeNull();
    expect(annualSavingsPercent(4.99, undefined)).toBeNull();
    expect(annualSavingsPercent(0, 10)).toBeNull();
    expect(annualSavingsPercent(5, 58)).toBeNull(); // 3%
    expect(annualSavingsPercent(5, 70)).toBeNull(); // costs more
    expect(annualSavingsPercent(Number.NaN, 10)).toBeNull();
  });
});

describe('entitlement details', () => {
  it('the free state grants nothing and expects no renewal or billing problem', () => {
    expect(FREE_ACCESS).toEqual({ isPro: false, source: 'none', productId: null, expiresAt: null, willRenew: false, billingIssue: false });
  });

  it('detects lifetime from the active entitlement’s product even before the purchase history lists it', () => {
    const a = deriveAccess(info({ pro: { productIdentifier: PRODUCT_IDS.lifetime, expirationDate: null } }));
    expect(a.source).toBe('lifetime');
  });

  it('lifetime never renews and never reports a billing problem, whatever the store says', () => {
    const a = deriveAccess(info({ pro: { ...LIFETIME_ENTITLEMENT, willRenew: true, billingIssueDetectedAt: '2026-10-01T00:00:00Z' }, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] }));
    expect(a).toEqual({ isPro: true, source: 'lifetime', productId: PRODUCT_IDS.lifetime, expiresAt: null, willRenew: false, billingIssue: false, subscriptionStillRenews: false });
  });

  // Bug hunt 2026-12-20: buying Lifetime does not cancel a running subscription, and the app hid Manage.
  it('a Lifetime owner whose earlier subscription still renews is told so', () => {
    const owns = { pro: LIFETIME_ENTITLEMENT, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] };
    expect(deriveAccess(info({ ...owns, renewingSubscriptionIds: [PRODUCT_IDS.monthly] })).subscriptionStillRenews).toBe(true);
    expect(deriveAccess(info({ ...owns, renewingSubscriptionIds: [] })).subscriptionStillRenews).toBe(false);
    expect(deriveAccess(info({ ...owns, renewingSubscriptionIds: [PRODUCT_IDS.lifetime] })).subscriptionStillRenews).toBe(false);
    // A subscriber (not Lifetime) is not flagged: the normal Manage button covers them.
    expect(deriveAccess(info({ pro: {}, renewingSubscriptionIds: [PRODUCT_IDS.monthly] })).subscriptionStillRenews).toBeUndefined();
  });

  it('a healthy subscription reports its own product, expiry and renewal, without a billing issue', () => {
    const a = deriveAccess(info({ pro: { productIdentifier: PRODUCT_IDS.annual } }));
    expect(a).toEqual({
      isPro: true,
      source: 'subscription',
      productId: PRODUCT_IDS.annual,
      expiresAt: '2026-11-20T00:00:00Z',
      willRenew: true,
      billingIssue: false,
    });
  });

  it('explains on the paywall why options are hidden', () => {
    expect(paywallPlan(FREE_ACCESS)).toEqual({ showSubscriptions: true, showLifetime: true, noticeKey: null });
    expect(paywallPlan(deriveAccess(info({ pro: {} })))).toEqual({ showSubscriptions: false, showLifetime: true, noticeKey: 'paywall.notice.cancelSubAfterLifetime' });
    expect(paywallPlan(deriveAccess(info({ pro: LIFETIME_ENTITLEMENT, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] })))).toEqual({
      showSubscriptions: false,
      showLifetime: false,
      noticeKey: 'paywall.notice.ownsLifetime',
    });
  });

  it('lifetime has no monthly AI allowance (it uses its one-time grant and packs)', () => {
    expect(monthlyAiAllowance(deriveAccess(info({ pro: LIFETIME_ENTITLEMENT, nonSubscriptionProductIds: [PRODUCT_IDS.lifetime] })))).toBe(0);
  });

  it('mentions savings from exactly 5 % up to, but not including, 100 %', () => {
    expect(annualSavingsPercent(10, 114)).toBe(5);
    expect(annualSavingsPercent(10, 115)).toBeNull(); // 4 %
    expect(annualSavingsPercent(10, 1)).toBe(99);
    expect(annualSavingsPercent(10, 1e-12)).toBeNull(); // rounds to 100 %: not a real price
    expect(annualSavingsPercent(-5, -30)).toBeNull();
  });
});
