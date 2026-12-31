/* A subscriber's paywall only lists Lifetime. When the offering has no Lifetime package (a store or
 * RevenueCat condition) while monthly and annual exist, the screen used to show no plans, no
 * "unavailable" text, no Retry, a disabled purchase button and a notice about buying a Lifetime plan
 * that is not shown. It now says purchases are unavailable, offers Retry and drops that notice. */
import { fireEvent, screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockFetchPackages = jest.fn();
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetchPackages(),
  purchase: jest.fn(),
  restore: jest.fn(),
}));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;

const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } };
const annual = { identifier: 'a', product: { priceString: '$39.99', price: 39.99, pricePerMonthString: '$3.33' } };
const lifetime = { identifier: 'l', product: { priceString: '$59.99', price: 59.99 } };
const CANCEL_NOTICE = /If you buy Lifetime, cancel the subscription/;
const SUBSCRIBER = { ...FREE_ACCESS, isPro: true, source: 'subscription' as const, productId: 'promptly_pro_monthly', willRenew: true };

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.setState({ access: SUBSCRIBER, loaded: true });
});
afterAll(() => useAccess.getState().setAccess(FREE_ACCESS));

describe('subscriber paywall without a Lifetime package', () => {
  it('says purchases are unavailable, offers Retry and drops the cancel-subscription notice', async () => {
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime: null });
    await renderScreen(<Paywall />);
    expect(await screen.findByTestId('paywall-unavailable')).toBeTruthy();
    expect(screen.getByTestId('paywall-retry')).toBeTruthy();
    expect(screen.queryByText(CANCEL_NOTICE)).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByTestId('paywall-subscribe')).toBeDisabled();

    // Retry fetches again and shows Lifetime once the offering has it.
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime });
    await fireEvent.press(screen.getByTestId('paywall-retry'));
    expect(await screen.findByLabelText('Lifetime, $59.99 once')).toBeTruthy();
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
    expect(screen.getByText(CANCEL_NOTICE)).toBeTruthy();
    expect(mockFetchPackages).toHaveBeenCalledTimes(2);
  });

  it('is unchanged when the offering has Lifetime: the plan and the notice show, no unavailable text', async () => {
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime });
    await renderScreen(<Paywall />);
    expect(await screen.findByLabelText('Lifetime, $59.99 once')).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByText(CANCEL_NOTICE)).toBeTruthy();
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
    expect(screen.queryByTestId('paywall-retry')).toBeNull();
    expect(screen.getByTestId('paywall-subscribe')).not.toBeDisabled();
  });
});

describe('paths that must stay as they were', () => {
  it('a Lifetime owner sees the thank-you notice and no unavailable text or Retry', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'lifetime', productId: 'promptly_lifetime' }, loaded: true });
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime });
    await renderScreen(<Paywall />);
    expect(await screen.findByText('You own Camfident Lifetime. Thank you!')).toBeTruthy();
    await screen.findByTestId('paywall-legal');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
    expect(screen.queryByTestId('paywall-retry')).toBeNull();
  });

  it('a free user without a Lifetime package still sees the subscriptions and no unavailable text', async () => {
    useAccess.setState({ access: FREE_ACCESS, loaded: true });
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime: null });
    await renderScreen(<Paywall />);
    expect(await screen.findByLabelText(/^Monthly, \$4\.99\/month/)).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
    expect(screen.queryByTestId('paywall-retry')).toBeNull();
  });
});
