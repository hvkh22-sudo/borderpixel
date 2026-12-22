/* Paywall "purchases unavailable" for screen readers. The text and the Retry button appear when the
 * offering fails to load (or loads with nothing this user can buy), and Retry unmounts them while it
 * reloads. The text had no live region and nothing announced it, so VoiceOver and TalkBack users never
 * heard that purchases are unavailable, neither on first load nor after a Retry that failed again. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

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
jest.mock('../../services/diagnosticsLog', () => ({ logDiagnostic: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;

const UNAVAILABLE = 'Purchases aren’t available right now. Please try again later.';
const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } };
const annual = { identifier: 'a', product: { priceString: '$39.99', price: 39.99, pricePerMonthString: '$3.33' } };
const SUBSCRIBER = { ...FREE_ACCESS, isPro: true, source: 'subscription' as const, productId: 'promptly_pro_monthly', willRenew: true };
const originalOS = Platform.OS;
const setOS = (os: 'ios' | 'android') => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

const deferred = () => {
  let reject!: (e: unknown) => void;
  const promise = new Promise((_, rej) => (reject = rej));
  return { promise, reject };
};

let announce: jest.SpyInstance;
const unavailableAnnouncements = () => announce.mock.calls.filter(([m]) => m === UNAVAILABLE).length;

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.setState({ access: FREE_ACCESS, loaded: true });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  announce.mockRestore();
  setOS(originalOS as 'ios' | 'android');
});
afterAll(() => useAccess.getState().setAccess(FREE_ACCESS));

describe('paywall unavailable state for screen readers', () => {
  it('iOS: announces purchases unavailable on first load and again when Retry fails again', async () => {
    setOS('ios');
    mockFetchPackages.mockRejectedValueOnce(new Error('offline'));
    await renderScreen(<Paywall />);
    await screen.findByTestId('paywall-unavailable');
    await waitFor(() => expect(unavailableAnnouncements()).toBe(1));

    const second = deferred();
    mockFetchPackages.mockReturnValueOnce(second.promise);
    await fireEvent.press(screen.getByTestId('paywall-retry'));
    // Reloading: the unavailable text and Retry are gone while the spinner shows.
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
    await act(async () => second.reject(new Error('still offline')));
    await screen.findByTestId('paywall-unavailable');
    await waitFor(() => expect(unavailableAnnouncements()).toBe(2));
    expect(mockFetchPackages).toHaveBeenCalledTimes(2);
  });

  it('iOS: announces it when the offering loads with nothing this user can buy', async () => {
    setOS('ios');
    useAccess.setState({ access: SUBSCRIBER, loaded: true });
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime: null });
    await renderScreen(<Paywall />);
    await screen.findByTestId('paywall-unavailable');
    await waitFor(() => expect(unavailableAnnouncements()).toBe(1));
  });

  it('Android: the unavailable text is a polite live region and is not announced programmatically', async () => {
    setOS('android');
    mockFetchPackages.mockRejectedValue(new Error('offline'));
    await renderScreen(<Paywall />);
    const text = await screen.findByTestId('paywall-unavailable');
    expect(text.props.accessibilityLiveRegion).toBe('polite');
    expect(unavailableAnnouncements()).toBe(0);
  });

  it('says nothing when the offering loads normally', async () => {
    setOS('ios');
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime: null });
    await renderScreen(<Paywall />);
    await screen.findByLabelText(/^Monthly, \$4\.99\/month/);
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
    expect(unavailableAnnouncements()).toBe(0);
  });
});
