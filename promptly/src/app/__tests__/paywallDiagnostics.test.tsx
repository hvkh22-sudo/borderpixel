/* B35: purchase, restore and offering failures reach the local diagnostics log; a cancelled purchase
 * does not. Nothing is sent anywhere: the log lives on the phone. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockFetchPackages = jest.fn();
const mockPurchase = jest.fn();
const mockRestore = jest.fn();
const mockLog = jest.fn();
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetchPackages(),
  purchase: (p: unknown) => mockPurchase(p),
  restore: () => mockRestore(),
}));
jest.mock('../../services/diagnosticsLog', () => ({ logDiagnostic: (...a: unknown[]) => mockLog(...a) }));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;

const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } };

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.getState().setAccess(FREE_ACCESS);
  mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime: null });
});

async function buy() {
  await renderScreen(<Paywall />);
  await screen.findByLabelText('Monthly, $4.99/month');
  await fireEvent.press(screen.getByTestId('paywall-subscribe'));
}

describe('Paywall diagnostics', () => {
  it('logs a failed purchase with the store message', async () => {
    mockPurchase.mockResolvedValue({ status: 'error', message: 'The store is not reachable (code 10)' });
    await buy();
    await screen.findByTestId('paywall-message');
    expect(mockLog).toHaveBeenCalledWith('purchase', 'purchase_failed', 'The store is not reachable (code 10)');
  });

  it('purchases turned off on the device: says where to allow them instead of "try again", and logs it', async () => {
    mockPurchase.mockResolvedValue({ status: 'not_allowed' });
    await buy();
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent(
      'Purchases are turned off on this device. Allow in-app purchases in the device settings (Screen Time or device management), then try again.',
    );
    expect(screen.queryByText('The purchase couldn’t be completed. Please try again.')).toBeNull();
    expect(mockLog).toHaveBeenCalledWith('purchase', 'purchase_not_allowed');
  });

  it('does not log a cancelled purchase', async () => {
    mockPurchase.mockResolvedValue({ status: 'cancelled' });
    await buy();
    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('paywall-restore')).not.toBeDisabled());
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('logs a restore that could not reach the store', async () => {
    const err = new Error('network down');
    mockRestore.mockRejectedValue(err);
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await screen.findByTestId('paywall-message');
    expect(mockLog).toHaveBeenCalledWith('purchase', 'restore_failed', err);
  });

  it('logs plans that failed to load', async () => {
    const err = new Error('offerings unavailable');
    mockFetchPackages.mockRejectedValue(err);
    await renderScreen(<Paywall />);
    await screen.findByTestId('paywall-unavailable');
    expect(mockLog).toHaveBeenCalledWith('purchase', 'offerings_failed', err);
  });

  it('offline: a failed restore says so in its own words, not a second copy of the load error', async () => {
    mockFetchPackages.mockRejectedValue(new Error('offerings unavailable'));
    mockRestore.mockResolvedValue(null);
    await renderScreen(<Paywall />);
    await screen.findByTestId('paywall-unavailable');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent('We couldn’t check your purchases right now. Please try again later.');
    expect(screen.getAllByText('Purchases aren’t available right now. Please try again later.')).toHaveLength(1);
  });

  it('a restore that throws gets the restore message too', async () => {
    mockRestore.mockRejectedValue(new Error('network down'));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent('We couldn’t check your purchases right now. Please try again later.');
  });
});
