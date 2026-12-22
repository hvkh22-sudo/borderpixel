/* B97: the paywall reports one `paywall_dismissed` when it closes without a purchase or a restore
 * that found Pro, and none when it closes because the user now has Pro. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockFetchPackages = jest.fn();
const mockPurchase = jest.fn();
const mockRestore = jest.fn();
const mockTrack = jest.fn();
const mockParams: { trigger?: string } = {};
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetchPackages(),
  purchase: (p: unknown) => mockPurchase(p),
  restore: () => mockRestore(),
}));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: (e: unknown) => mockTrack(e) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;

const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } };
const proInfo = {
  entitlements: { active: { pro: { isActive: true, productIdentifier: 'promptly_pro_monthly', willRenew: true, expirationDate: null, billingIssueDetectedAt: null } } },
  nonSubscriptionProductIds: [],
};
const dismissed = () => mockTrack.mock.calls.map((c) => c[0]).filter((e: { name: string }) => e.name === 'paywall_dismissed');

beforeEach(() => {
  jest.clearAllMocks();
  delete mockParams.trigger;
  useAccess.getState().setAccess(FREE_ACCESS);
  mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime: null });
});

describe('paywall_dismissed', () => {
  it('is sent once, with the trigger, when the paywall closes without a purchase', async () => {
    mockParams.trigger = 'voiceFollow';
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    expect(dismissed()).toEqual([]);
    await view.unmount();
    expect(dismissed()).toEqual([{ name: 'paywall_dismissed', trigger: 'voiceFollow' }]);
  });

  it('tracks an unknown trigger as general, and a cancelled purchase still counts as dismissed', async () => {
    mockParams.trigger = 'somethingElse';
    mockPurchase.mockResolvedValue({ status: 'cancelled' });
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_failed' })));
    await view.unmount();
    expect(dismissed()).toEqual([{ name: 'paywall_dismissed', trigger: 'general' }]);
  });

  it('is not sent when the paywall closes after a purchase', async () => {
    mockPurchase.mockResolvedValue({ status: 'purchased', info: proInfo });
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_completed' })));
    await view.unmount();
    expect(dismissed()).toEqual([]);
  });

  it('is not sent when the paywall closes after a restore that found Pro', async () => {
    mockRestore.mockResolvedValue(proInfo);
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith({ name: 'purchase_restored', found: true }));
    await view.unmount();
    expect(dismissed()).toEqual([]);
  });
});

/* A subscriber opens the paywall to upgrade to Lifetime (Settings > Subscription). Pro they already
 * had when it opened is not Pro that closed it: leaving without Lifetime is a dismissal. */
describe('paywall_dismissed for a subscriber looking at Lifetime', () => {
  const lifetime = { identifier: 'l', product: { priceString: '$59.99', price: 59.99 } };
  const SUBSCRIBER = { ...FREE_ACCESS, isPro: true, source: 'subscription' as const, productId: 'promptly_pro_monthly', willRenew: true };
  beforeEach(() => {
    useAccess.setState({ access: SUBSCRIBER, loaded: true });
    mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime });
  });
  afterAll(() => useAccess.getState().setAccess(FREE_ACCESS));

  it('is sent once when the subscriber closes without buying', async () => {
    mockParams.trigger = 'voiceFollow';
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Lifetime, $59.99 once');
    await view.unmount();
    expect(dismissed()).toEqual([{ name: 'paywall_dismissed', trigger: 'voiceFollow' }]);
  });

  it('is sent once when the subscriber closes during a Lifetime purchase that is then cancelled', async () => {
    let resolve!: (v: { status: 'cancelled' }) => void;
    mockPurchase.mockReturnValue(new Promise((r) => (resolve = r)));
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Lifetime, $59.99 once');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    await view.unmount();
    expect(dismissed()).toEqual([]);
    resolve({ status: 'cancelled' });
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_failed', product: 'lifetime' })));
    await waitFor(() => expect(dismissed()).toEqual([{ name: 'paywall_dismissed', trigger: 'general' }]));
  });
});

/* router.back() is global: once the user has left the paywall (Close, swipe-down, Android Back), a
 * purchase or restore that finishes later must not pop the screen that is now on top. */
describe('a purchase or restore that finishes after the paywall closed', () => {
  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };
  const { router } = require('expo-router');

  it('purchase: does not go back, but still grants Pro', async () => {
    const d = deferred<{ status: 'purchased'; info: typeof proInfo }>();
    mockPurchase.mockReturnValue(d.promise);
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    await view.unmount();
    d.resolve({ status: 'purchased', info: proInfo });
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_completed' })));
    expect(useAccess.getState().access.isPro).toBe(true);
    expect(router.back).not.toHaveBeenCalled();
    // The visit ended in a purchase: it is not also counted as dismissed.
    expect(dismissed()).toEqual([]);
  });

  it('restore: does not go back or announce, but still grants Pro', async () => {
    const { AccessibilityInfo } = require('react-native');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const d = deferred<typeof proInfo>();
    mockRestore.mockReturnValue(d.promise);
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => expect(mockRestore).toHaveBeenCalled());
    await view.unmount();
    d.resolve(proInfo);
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith({ name: 'purchase_restored', found: true }));
    expect(useAccess.getState().access.isPro).toBe(true);
    expect(router.back).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalledWith('Purchases restored');
    expect(dismissed()).toEqual([]);
  });

  it('purchase cancelled after the paywall closed: one paywall_dismissed, sent once it is known', async () => {
    const d = deferred<{ status: 'cancelled' }>();
    mockPurchase.mockReturnValue(d.promise);
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    await view.unmount();
    // Not yet: the running purchase may still end in Pro.
    expect(dismissed()).toEqual([]);
    d.resolve({ status: 'cancelled' });
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_failed' })));
    await waitFor(() => expect(dismissed()).toEqual([{ name: 'paywall_dismissed', trigger: 'general' }]));
    expect(router.back).not.toHaveBeenCalled();
  });

  it('purchase that errors after the paywall closed, with Pro already delivered by the listener: no paywall_dismissed', async () => {
    const d = deferred<{ status: 'error' }>();
    mockPurchase.mockReturnValue(d.promise);
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    await view.unmount();
    useAccess.getState().setAccess({ ...FREE_ACCESS, isPro: true }); // a late receipt for this attempt
    d.resolve({ status: 'error' });
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_failed' })));
    expect(dismissed()).toEqual([]);
  });

  it('restore that finds nothing after the paywall closed: one paywall_dismissed', async () => {
    const d = deferred<typeof proInfo>();
    mockRestore.mockReturnValue(d.promise);
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => expect(mockRestore).toHaveBeenCalled());
    await view.unmount();
    expect(dismissed()).toEqual([]);
    d.resolve({ entitlements: { active: {} }, nonSubscriptionProductIds: [] } as unknown as typeof proInfo);
    await waitFor(() => expect(mockTrack).toHaveBeenCalledWith({ name: 'purchase_restored', found: false }));
    await waitFor(() => expect(dismissed()).toEqual([{ name: 'paywall_dismissed', trigger: 'general' }]));
  });

  it('purchase while the paywall is still open goes back exactly once', async () => {
    mockPurchase.mockResolvedValue({ status: 'purchased', info: proInfo });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(useAccess.getState().access.isPro).toBe(true);
  });

  it('restore while the paywall is still open goes back exactly once', async () => {
    mockRestore.mockResolvedValue(proInfo);
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(useAccess.getState().access.isPro).toBe(true);
  });
});
