/* Paywall (B48): Terms and Privacy links by testID (Guideline 3.1.2; flow 06 asserts them), and the
   offline state the offline e2e pass expects (unavailable + Retry, also with the links still there). */
import { fireEvent, screen } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { config } from '../../services/config';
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

const originalOS = Platform.OS;
const setOS = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.getState().setAccess(FREE_ACCESS);
});

afterEach(() => setOS(originalOS));

describe('Paywall legal links', () => {
  it('opens the Terms and Privacy pages from their testIDs', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockFetchPackages.mockResolvedValue({ monthly: { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } }, annual: null, lifetime: null });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    expect(screen.getByTestId('paywall-legal')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('paywall-terms'));
    expect(open).toHaveBeenLastCalledWith(config.termsUrl);
    await fireEvent.press(screen.getByTestId('paywall-privacy'));
    expect(open).toHaveBeenLastCalledWith(config.privacyUrl);
  });

  it('offline: says prices are unavailable, offers Retry, and keeps the legal links', async () => {
    mockFetchPackages.mockRejectedValue(new Error('network'));
    await renderScreen(<Paywall />);
    await screen.findByTestId('paywall-unavailable');
    expect(screen.getByTestId('paywall-retry')).toBeTruthy();
    expect(screen.getByTestId('paywall-legal')).toBeTruthy();
    expect(screen.getByTestId('paywall-terms')).toBeTruthy();
    expect(screen.getByTestId('paywall-privacy')).toBeTruthy();
    // Retry while still offline lands on the same state again (what the offline flow asserts).
    await fireEvent.press(screen.getByTestId('paywall-retry'));
    expect(await screen.findByTestId('paywall-retry')).toBeTruthy();
    expect(mockFetchPackages).toHaveBeenCalledTimes(2);
  });
});

describe('Paywall renewal terms (Guideline 3.1.2)', () => {
  // A subscription plan names the store it renews in: the Apple wording on iOS, Google Play's on Android.
  it.each([
    { os: 'ios' as const, store: 'charged to your Apple Account', other: 'Google Play' },
    { os: 'android' as const, store: 'charged to your Google Play account', other: 'Apple' },
  ])('shows the $os store wording for a subscription plan', async ({ os, store, other }) => {
    setOS(os);
    mockFetchPackages.mockResolvedValue({ monthly: { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } }, annual: null, lifetime: null });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    const legal = screen.getByTestId('paywall-legal');
    expect(legal).toHaveTextContent(`$4.99/month, ${store} when you confirm.`, { exact: false });
    expect(legal).not.toHaveTextContent(other, { exact: false });
  });
});
