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
  PURCHASES_ERROR_CODE: { PURCHASE_CANCELLED_ERROR: '1', PAYMENT_PENDING_ERROR: '20' },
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

const rcInfo = (opts: { active?: boolean; product?: string; nonSub?: string[] } = {}) => ({
  entitlements: {
    active: opts.active
      ? {
          pro: {
            isActive: true,
            productIdentifier: opts.product ?? PRODUCT_IDS.monthly,
            expirationDate: '2030-01-01T00:00:00Z',
            willRenew: true,
            billingIssueDetectedAt: null,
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
    await p.openManageSubscriptions();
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
