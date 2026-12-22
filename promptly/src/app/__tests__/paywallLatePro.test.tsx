/* Pro that arrives after the purchase call returned (Ask to Buy / Android pending payment approved, or
 * a store charge whose receipt post failed and RevenueCat delivers later through the customer-info
 * listener) closes the paywall the way a completed purchase does, instead of leaving a stale "pending"
 * or "couldn't be completed" message over a plan list that now only offers Lifetime. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS, deriveAccess } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockFetchPackages = jest.fn();
const mockPurchase = jest.fn();
const mockRestore = jest.fn();
const mockTrack = jest.fn();
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetchPackages(),
  purchase: (p: unknown) => mockPurchase(p),
  restore: () => mockRestore(),
}));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: (e: unknown) => mockTrack(e) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;
const { router } = require('expo-router');

const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } };
const lifetime = { identifier: 'l', product: { priceString: '$59.99', price: 59.99 } };
const subInfo = {
  entitlements: { active: { pro: { isActive: true, productIdentifier: 'promptly_pro_monthly', willRenew: true, expirationDate: null, billingIssueDetectedAt: null } } },
  nonSubscriptionProductIds: [] as string[],
};
const lifetimeInfo = {
  entitlements: { active: { pro: { isActive: true, productIdentifier: 'promptly_lifetime', willRenew: false, expirationDate: null, billingIssueDetectedAt: null } } },
  nonSubscriptionProductIds: ['promptly_lifetime'],
};
const events = (name: string) => mockTrack.mock.calls.map((c) => c[0]).filter((e: { name: string }) => e.name === name);
/** What useBootstrap's customer-info listener does when RevenueCat reports a change. */
const listenerDelivers = (info: typeof subInfo) => act(() => useAccess.getState().setAccess(deriveAccess(info)));

let said: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  useAccess.getState().setAccess(FREE_ACCESS);
  useAccess.setState({ proGrantedAt: null });
  mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime });
  said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => said.mockRestore());

describe('Pro that arrives while the paywall is open', () => {
  it.each([
    ['pending', { status: 'pending' }, 'Your purchase is pending approval.'],
    ['error', { status: 'error', message: 'receipt post failed' }, 'The purchase couldn’t be completed. Please try again.'],
  ])('after a %s purchase: clears the message, records Pro, announces it and closes once', async (_name, outcome, text) => {
    mockPurchase.mockResolvedValue(outcome);
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent(text);
    expect(router.back).not.toHaveBeenCalled();

    await listenerDelivers(subInfo);

    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('paywall-message')).toBeNull();
    expect(said).toHaveBeenCalledWith('Pro is now active. Thank you!');
    expect(useAccess.getState().proGrantedAt).not.toBeNull();
    expect(events('purchase_completed')).toEqual([{ name: 'purchase_completed', product: 'monthly' }]);

    // A later update from the listener (a renewal, another device) does not close anything again.
    await listenerDelivers(subInfo);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(events('purchase_completed')).toHaveLength(1);
  });

  it('is not reported as paywall_dismissed when the screen then unmounts', async () => {
    mockPurchase.mockResolvedValue({ status: 'pending' });
    const view = await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await screen.findByTestId('paywall-message');
    await listenerDelivers(subInfo);
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    await view.unmount();
    expect(events('paywall_dismissed')).toEqual([]);
  });

  it('without a purchase attempt here (Pro from another device): closes, but tracks no purchase', async () => {
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await listenerDelivers(subInfo);
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(events('purchase_completed')).toEqual([]);
  });

  it('after a purchase the device refused (purchases turned off): closes, but credits no plan', async () => {
    mockPurchase.mockResolvedValue({ status: 'not_allowed' });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(events('purchase_failed')).toHaveLength(1));
    await listenerDelivers(subInfo);
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(events('purchase_completed')).toEqual([]);
  });

  it('after a cancelled attempt: closes, but does not credit the cancelled plan', async () => {
    mockPurchase.mockResolvedValue({ status: 'cancelled' });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(events('purchase_failed')).toHaveLength(1));
    await listenerDelivers(subInfo);
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(events('purchase_completed')).toEqual([]);
  });

  it('does not credit a pending plan when a different kind of Pro arrives', async () => {
    mockPurchase.mockResolvedValue({ status: 'pending' });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await screen.findByTestId('paywall-message');
    await listenerDelivers(lifetimeInfo);
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(events('purchase_completed')).toEqual([]);
  });

  it('a purchase that succeeds goes back and tracks exactly once, even when the listener reports it first', async () => {
    let resolve!: (v: unknown) => void;
    mockPurchase.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    // RevenueCat's listener can fire before purchasePackage resolves.
    await listenerDelivers(subInfo);
    await act(async () => resolve({ status: 'purchased', info: subInfo }));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(events('purchase_completed')).toEqual([{ name: 'purchase_completed', product: 'monthly' }]);
    await listenerDelivers(subInfo);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('a plain successful purchase still goes back exactly once', async () => {
    mockPurchase.mockResolvedValue({ status: 'purchased', info: subInfo });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(events('purchase_completed')).toEqual([{ name: 'purchase_completed', product: 'monthly' }]);
  });
});

describe('a paywall opened by someone who already has Pro', () => {
  it('stays open (a subscriber looking at Lifetime), even when the listener reports Pro again', async () => {
    useAccess.getState().setAccess(deriveAccess(subInfo));
    await renderScreen(<Paywall />);
    await screen.findByLabelText(/^Lifetime/);
    await listenerDelivers(subInfo);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('opened before access loaded: the first load is not read as Pro arriving', async () => {
    useAccess.setState({ access: FREE_ACCESS, loaded: false });
    await renderScreen(<Paywall />);
    await waitFor(() => expect(mockFetchPackages).toHaveBeenCalled());
    await listenerDelivers(subInfo);
    await screen.findByLabelText(/^Lifetime/);
    expect(router.back).not.toHaveBeenCalled();
  });
});
