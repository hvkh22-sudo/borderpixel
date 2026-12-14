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
