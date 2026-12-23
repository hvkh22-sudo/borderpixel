/* F5: where Voice Follow cannot run (and AI is off) Pro unlocks nothing, so nothing is sold: the
 * paywall route opened anyway (deep link, stale navigation) shows no plans and no purchase button. */
import { act, screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockParams: { trigger?: string } = {};
let mockVoiceFollow: { ok: boolean; reason?: string } = { ok: false, reason: 'os_too_old' };
const mockFetch = jest.fn();
const mockTrack = jest.fn();
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetch(),
  purchase: jest.fn(),
  restore: jest.fn(),
}));
jest.mock('../../services/ai', () => ({ aiAvailable: () => false }));
jest.mock('../../services/deviceSupport', () => ({ support: { voiceFollow: () => mockVoiceFollow } }));
jest.mock('../../services/analytics', () => ({ track: (e: unknown) => mockTrack(e) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;
const viewed = () => mockTrack.mock.calls.map(([e]) => e.name).filter((n: string) => n.startsWith('paywall_'));

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue({ monthly: { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } }, annual: null, lifetime: null });
  useAccess.getState().setAccess(FREE_ACCESS);
  mockVoiceFollow = { ok: false, reason: 'os_too_old' };
  mockParams.trigger = 'voiceFollow';
});

describe('Paywall where Voice Follow cannot run', () => {
  it('shows no plans or purchase button, only why and Restore, and reports no paywall view', async () => {
    const r = await renderScreen(<Paywall />);
    await act(async () => {});
    expect(screen.getByTestId('paywall-no-benefits')).toHaveTextContent(/nothing to buy here/);
    expect(screen.getByTestId('paywall-restore')).toBeTruthy();
    expect(screen.getByTestId('paywall-close')).toBeTruthy();
    expect(screen.queryByTestId('paywall-subscribe')).toBeNull();
    expect(screen.queryByTestId('paywall-legal')).toBeNull();
    expect(screen.queryByLabelText('Monthly, $4.99/month')).toBeNull();
    expect(screen.queryByText(/free Voice Follow takes/)).toBeNull();
    await r.unmount();
    expect(viewed()).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sells and reports the view once the recognizer comes back', async () => {
    jest.useFakeTimers();
    try {
      mockVoiceFollow = { ok: false, reason: 'no_recognizer' };
      const r = await renderScreen(<Paywall />);
      expect(screen.queryByTestId('paywall-subscribe')).toBeNull();
      mockVoiceFollow = { ok: true };
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      await act(async () => {});
      expect(screen.getByTestId('paywall-subscribe')).not.toBeDisabled();
      expect(viewed()).toEqual(['paywall_viewed']);
      // Unmounted while the timers are still fake.
      await r.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
