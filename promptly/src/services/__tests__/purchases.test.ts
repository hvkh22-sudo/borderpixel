/* RevenueCat wrapper: purchase outcomes (a cancelled or pending payment is never shown as an error
 * or as Pro), the CustomerInfo mapping access is derived from, and a build without a key. */
import { deriveAccess, PRODUCT_IDS } from '../../features/monetization/entitlements';

const mockPurchases = {
  configure: jest.fn(),
  setLogLevel: jest.fn(() => Promise.resolve()),
  getCustomerInfo: jest.fn(),
  purchasePackage: jest.fn(),
  restorePurchases: jest.fn(),
  getOfferings: jest.fn(),
  addCustomerInfoUpdateListener: jest.fn(),
  removeCustomerInfoUpdateListener: jest.fn(),
  getAppUserID: jest.fn(() => Promise.resolve('$RCAnonymousID:abc')),
  showManageSubscriptions: jest.fn(() => Promise.resolve()),
  PURCHASES_ERROR_CODE: { PURCHASE_CANCELLED_ERROR: '1', PURCHASE_NOT_ALLOWED_ERROR: '3', PAYMENT_PENDING_ERROR: '20' },
};
const mockConfig = { revenueCatApiKey: 'appl_test' };

jest.mock('react-native-purchases', () => ({ __esModule: true, default: mockPurchases, LOG_LEVEL: { WARN: 'WARN' } }));
jest.mock('../config', () => ({ config: mockConfig }));

type PurchasesModule = typeof import('../purchases');

function load(): PurchasesModule {
  let mod!: PurchasesModule;
  jest.isolateModules(() => {
    mod = require('../purchases');
  });
  return mod;
}

const rcInfo = (
  opts: { active?: boolean; product?: string; nonSub?: string[]; willRenew?: boolean; billingIssueDetectedAt?: string | null } = {},
) => ({
  entitlements: {
    active: opts.active
      ? {
          pro: {
            isActive: true,
            productIdentifier: opts.product ?? PRODUCT_IDS.monthly,
            expirationDate: '2030-01-01T00:00:00Z',
            willRenew: opts.willRenew ?? true,
            billingIssueDetectedAt: opts.billingIssueDetectedAt ?? null,
            // Fields the app does not read are dropped by the mapping.
            periodType: 'NORMAL',
          },
        }
      : {},
  },
  nonSubscriptionTransactions: (opts.nonSub ?? []).map((productIdentifier) => ({ productIdentifier })),
});

beforeEach(() => {
  jest.clearAllMocks();
  mockConfig.revenueCatApiKey = 'appl_test';
});

describe('purchases', () => {
  it('configures the SDK once, anonymously', async () => {
    const p = load();
    mockPurchases.getCustomerInfo.mockResolvedValue(rcInfo());
    await p.fetchCustomerInfo();
    await p.fetchCustomerInfo();
    expect(mockPurchases.configure).toHaveBeenCalledTimes(1);
    expect(mockPurchases.configure).toHaveBeenCalledWith({ apiKey: 'appl_test' });
  });

  it('maps CustomerInfo to what access needs, including lifetime', async () => {
    const p = load();
    mockPurchases.getCustomerInfo.mockResolvedValue(rcInfo({ active: true, product: PRODUCT_IDS.lifetime, nonSub: [PRODUCT_IDS.lifetime] }));
    const info = await p.fetchCustomerInfo();
    expect(info?.nonSubscriptionProductIds).toEqual([PRODUCT_IDS.lifetime]);
    expect(Object.keys(info!.entitlements.active.pro!)).not.toContain('periodType');
    expect(deriveAccess(info).source).toBe('lifetime');
  });

  it.each([
    { willRenew: true, billingIssueDetectedAt: null },
    { willRenew: false, billingIssueDetectedAt: null },
    { willRenew: true, billingIssueDetectedAt: '2026-12-01T10:00:00Z' },
    { willRenew: false, billingIssueDetectedAt: '2026-12-01T10:00:00Z' },
  ])('carries renewal and billing issue of a subscription through (%o)', async ({ willRenew, billingIssueDetectedAt }) => {
    const p = load();
    mockPurchases.getCustomerInfo.mockResolvedValue(rcInfo({ active: true, product: PRODUCT_IDS.annual, willRenew, billingIssueDetectedAt }));
    const info = await p.fetchCustomerInfo();
    expect(info!.entitlements.active.pro).toMatchObject({ willRenew, billingIssueDetectedAt });
    expect(deriveAccess(info)).toMatchObject({
      isPro: true,
      source: 'subscription',
      productId: PRODUCT_IDS.annual,
      willRenew,
      billingIssue: billingIssueDetectedAt != null,
    });
  });

  it('reports a purchase as purchased with the new access', async () => {
    const p = load();
    mockPurchases.purchasePackage.mockResolvedValue({ customerInfo: rcInfo({ active: true }) });
    const out = await p.purchase({} as never);
    expect(out.status).toBe('purchased');
    if (out.status === 'purchased') expect(deriveAccess(out.info).isPro).toBe(true);
  });

  it('treats a cancel as cancelled, whether flagged or coded', async () => {
    const p = load();
    mockPurchases.purchasePackage.mockRejectedValueOnce({ userCancelled: true });
    expect(await p.purchase({} as never)).toEqual({ status: 'cancelled' });
    mockPurchases.purchasePackage.mockRejectedValueOnce({ code: '1' });
    expect(await p.purchase({} as never)).toEqual({ status: 'cancelled' });
  });

  it('treats a payment waiting for approval as pending, not as Pro or an error', async () => {
    const p = load();
    mockPurchases.purchasePackage.mockRejectedValueOnce({ code: '20', message: 'pending' });
    expect(await p.purchase({} as never)).toEqual({ status: 'pending' });
  });

  // Bug hunt: a device where in-app purchases are turned off (Screen Time, device management, Play
  // billing not allowed) got "please try again", which can never work.
  it('treats purchases turned off on the device as not allowed, not a retryable error', async () => {
    const p = load();
    mockPurchases.purchasePackage.mockRejectedValueOnce({ code: '3', message: 'The device or user is not allowed to make the purchase.' });
    expect(await p.purchase({} as never)).toEqual({ status: 'not_allowed' });
  });

  it('passes other store errors on with a message', async () => {
    const p = load();
    mockPurchases.purchasePackage.mockRejectedValueOnce({ code: '2', message: 'Store problem' });
    expect(await p.purchase({} as never)).toEqual({ status: 'error', message: 'Store problem' });
    mockPurchases.purchasePackage.mockRejectedValueOnce({});
    expect(await p.purchase({} as never)).toEqual({ status: 'error', message: 'Purchase failed' });
  });

  it('reads the current offering packages and copes with none', async () => {
    const p = load();
    mockPurchases.getOfferings.mockResolvedValueOnce({ current: { monthly: { id: 'm' }, annual: null, lifetime: { id: 'l' } } });
    expect(await p.fetchPackages()).toEqual({ monthly: { id: 'm' }, annual: null, lifetime: { id: 'l' } });
    mockPurchases.getOfferings.mockResolvedValueOnce({ current: null });
    expect(await p.fetchPackages()).toEqual({ monthly: null, annual: null, lifetime: null });
  });

  it('removes exactly the listener it added', () => {
    const p = load();
    const cb = jest.fn();
    const off = p.subscribeCustomerInfo(cb);
    const listener = mockPurchases.addCustomerInfoUpdateListener.mock.calls[0][0];
    listener(rcInfo({ active: true }));
    expect(deriveAccess(cb.mock.calls[0][0]).isPro).toBe(true);
    off();
    expect(mockPurchases.removeCustomerInfoUpdateListener).toHaveBeenCalledWith(listener);
  });

  it('does nothing without a key (store builds without RevenueCat): free tier, no SDK calls', async () => {
    mockConfig.revenueCatApiKey = '';
    const p = load();
    expect(p.purchasesAvailable()).toBe(false);
    expect(await p.fetchCustomerInfo()).toBeNull();
    expect(await p.restore()).toBeNull();
    expect(await p.appUserId()).toBeNull();
    expect(await p.fetchPackages()).toEqual({ monthly: null, annual: null, lifetime: null });
    p.subscribeCustomerInfo(jest.fn())();
    // Nothing to open without RevenueCat: the caller shows "couldn't open" instead of doing nothing.
    await expect(p.openManageSubscriptions()).rejects.toThrow();
    expect(mockPurchases.configure).not.toHaveBeenCalled();
    expect(mockPurchases.getCustomerInfo).not.toHaveBeenCalled();
    expect(mockPurchases.showManageSubscriptions).not.toHaveBeenCalled();
  });

  it('restores purchases through the SDK', async () => {
    const p = load();
    mockPurchases.restorePurchases.mockResolvedValue(rcInfo({ active: true, product: PRODUCT_IDS.annual }));
    expect(deriveAccess(await p.restore()).productId).toBe(PRODUCT_IDS.annual);
  });
});

// Bug hunt 2026-12-20: showManageSubscriptions is iOS only (it throws on Android), so Manage did
// nothing for every Android subscriber.
describe('openManageSubscriptions', () => {
  const { Linking, Platform } = require('react-native');
  afterEach(() => jest.restoreAllMocks());

  it('iOS: StoreKit\'s sheet', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await load().openManageSubscriptions();
    expect(mockPurchases.showManageSubscriptions).toHaveBeenCalledTimes(1);
  });

  it("Android: the store's management URL, else Play's subscriptions page", async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    mockPurchases.getCustomerInfo.mockResolvedValue({ managementURL: 'https://play.google.com/store/account/subscriptions?sku=x' });
    const p = load();
    await p.openManageSubscriptions();
    expect(open).toHaveBeenLastCalledWith('https://play.google.com/store/account/subscriptions?sku=x');
    mockPurchases.getCustomerInfo.mockRejectedValue(new Error('offline'));
    await p.openManageSubscriptions();
    expect(open).toHaveBeenLastCalledWith(p.PLAY_SUBSCRIPTIONS_URL);
    expect(mockPurchases.showManageSubscriptions).not.toHaveBeenCalled();
  });
});

describe('renewing subscriptions', () => {
  it('lists active subscriptions that will renew (a Lifetime owner may still have one)', () => {
    const p = load();
    const info = {
      ...rcInfo({ active: true, product: PRODUCT_IDS.lifetime, nonSub: [PRODUCT_IDS.lifetime] }),
      subscriptionsByProductIdentifier: {
        [PRODUCT_IDS.monthly]: { isActive: true, willRenew: true },
        [PRODUCT_IDS.annual]: { isActive: true, willRenew: false },
        old: { isActive: false, willRenew: true },
      },
    };
    const like = p.toCustomerInfoLike(info as never);
    expect(like.renewingSubscriptionIds).toEqual([PRODUCT_IDS.monthly]);
    expect(deriveAccess(like)).toMatchObject({ source: 'lifetime', subscriptionStillRenews: true });
  });
});
