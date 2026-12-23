/* B33: Settings › Subscription offers Restore without opening the paywall, and free users see how many
 * free Voice Follow takes are left. B35: a failed restore reaches the local diagnostics log. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockRestore = jest.fn();
const mockLog = jest.fn();
const mockTrack = jest.fn();
const mockManage = jest.fn();
let mockAiOn = false;
jest.mock('../../services/purchases', () => ({
  restore: () => mockRestore(),
  openManageSubscriptions: () => mockManage(),
}));
jest.mock('../../services/ai', () => ({ aiAvailable: () => mockAiOn }));
jest.mock('../../services/diagnosticsLog', () => ({ logDiagnostic: (...a: unknown[]) => mockLog(...a) }));
jest.mock('../../services/analytics', () => ({ track: (e: unknown) => mockTrack(e) }));
let mockVoiceFollowOk = true;
jest.mock('../../services/deviceSupport', () => ({ support: { voiceFollow: () => (mockVoiceFollowOk ? { ok: true } : { ok: false, reason: 'no_recognizer' }) } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } }));

const Subscription = require('../settings/subscription').default;
const proInfo = { entitlements: { active: { pro: { isActive: true, productIdentifier: 'promptly_pro_annual', willRenew: true, expirationDate: null, billingIssueDetectedAt: null } } }, nonSubscriptionProductIds: [] };

beforeEach(() => {
  jest.clearAllMocks();
  mockVoiceFollowOk = true;
  mockAiOn = false;
  mockManage.mockResolvedValue(undefined);
  useAccess.setState({ access: FREE_ACCESS, loaded: true, usage: { voiceFollowSessionsUsed: 3 }, proGrantedAt: null });
});

describe('Subscription screen', () => {
  it('opens one paywall for a double tap on Upgrade', async () => {
    const push = require('expo-router').router.push as jest.Mock;
    await renderScreen(<Subscription />);
    const upgrade = screen.getByTestId('subscription-upgrade');
    await act(async () => {
      fireEvent.press(upgrade);
      fireEvent.press(upgrade);
    });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(push.mock.calls.filter(([p]: [string]) => String(p).startsWith('/paywall'))).toHaveLength(1);
  });

  it('shows a free user how many free Voice Follow takes are left', async () => {
    await renderScreen(<Subscription />);
    expect(screen.getByTestId('subscription-free-takes')).toHaveTextContent('7 of 10 free Voice Follow takes left');
  });

  it('says when the free takes are used up', async () => {
    useAccess.setState({ usage: { voiceFollowSessionsUsed: 12 } });
    await renderScreen(<Subscription />);
    expect(screen.getByTestId('subscription-free-takes')).toHaveTextContent('You’ve used all 10 free Voice Follow takes');
  });

  it('shows no free-take count to Pro users or where Voice Follow cannot run', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    const r = await renderScreen(<Subscription />);
    expect(screen.queryByTestId('subscription-free-takes')).toBeNull();
    await r.unmount();
    useAccess.setState({ access: FREE_ACCESS });
    mockVoiceFollowOk = false;
    await renderScreen(<Subscription />);
    expect(screen.queryByTestId('subscription-free-takes')).toBeNull();
  });

  it('shows no free-take count before purchases have loaded (a Pro user still looks free then)', async () => {
    useAccess.setState({ loaded: false });
    await renderScreen(<Subscription />);
    expect(screen.queryByTestId('subscription-free-takes')).toBeNull();
  });

  it('restores purchases from the screen and updates the plan', async () => {
    mockRestore.mockResolvedValue(proInfo);
    await renderScreen(<Subscription />);
    expect(screen.getByText('Free plan')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('subscription-restore'));
    expect(await screen.findByTestId('subscription-message')).toHaveTextContent('Purchases restored');
    expect(useAccess.getState().access).toMatchObject({ isPro: true, source: 'subscription' });
    expect(screen.getByText('Pro')).toBeTruthy();
    expect(mockTrack).toHaveBeenCalledWith({ name: 'purchase_restored', found: true });
    // AI Studio reads this to say "activating" while the AI server still sees Free.
    expect(useAccess.getState().proGrantedAt).not.toBeNull();
  });

  it('says nothing was found, and that purchases could not be checked when the store fails', async () => {
    mockRestore.mockResolvedValue({ entitlements: { active: {} }, nonSubscriptionProductIds: [] });
    await renderScreen(<Subscription />);
    await fireEvent.press(screen.getByTestId('subscription-restore'));
    expect(await screen.findByTestId('subscription-message')).toHaveTextContent('No previous purchases found');
    expect(useAccess.getState().proGrantedAt).toBeNull();

    const err = new Error('network');
    mockRestore.mockRejectedValue(err);
    await waitFor(() => expect(screen.getByTestId('subscription-restore')).not.toBeDisabled());
    await fireEvent.press(screen.getByTestId('subscription-restore'));
    await waitFor(() => expect(screen.getByTestId('subscription-message')).toHaveTextContent(/^We couldn’t check your purchases right now/));
    expect(mockLog).toHaveBeenCalledWith('purchase', 'restore_failed', err);
  });

  it('keeps Pro when the store cannot be reached', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    mockRestore.mockRejectedValue(new Error('network'));
    await renderScreen(<Subscription />);
    await fireEvent.press(screen.getByTestId('subscription-restore'));
    await screen.findByTestId('subscription-message');
    expect(useAccess.getState().access.isPro).toBe(true);
  });

  it('offers no Restore to lifetime owners (nothing more to restore)', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'lifetime' } });
    await renderScreen(<Subscription />);
    expect(screen.queryByTestId('subscription-restore')).toBeNull();
  });

  // Bug hunt 2026-12-20.
  it('keeps Manage, and says why, for a Lifetime owner whose subscription still renews', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'lifetime', subscriptionStillRenews: true } });
    await renderScreen(<Subscription />);
    expect(screen.getByTestId('subscription-still-renews')).toHaveTextContent(/earlier subscription is still set to renew/);
    await fireEvent.press(screen.getByTestId('subscription-manage'));
    expect(mockManage).toHaveBeenCalledTimes(1);
  });

  it('a Lifetime owner with nothing renewing sees no Manage and no note', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'lifetime', subscriptionStillRenews: false } });
    await renderScreen(<Subscription />);
    expect(screen.queryByTestId('subscription-manage')).toBeNull();
    expect(screen.queryByTestId('subscription-still-renews')).toBeNull();
  });

  it('says so and logs it when the store page cannot be opened', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    const err = new Error('UnsupportedPlatformError');
    mockManage.mockRejectedValue(err);
    await renderScreen(<Subscription />);
    await fireEvent.press(screen.getByTestId('subscription-manage'));
    expect(await screen.findByTestId('subscription-message')).toHaveTextContent(/Couldn’t open your subscriptions/);
    expect(mockLog).toHaveBeenCalledWith('purchase', 'manage_failed', err);
  });

  it('offers no Upgrade where Pro unlocks nothing (no Voice Follow, AI off), but keeps Restore', async () => {
    mockVoiceFollowOk = false;
    const r = await renderScreen(<Subscription />);
    expect(screen.queryByTestId('subscription-upgrade')).toBeNull();
    expect(screen.getByTestId('subscription-restore')).toBeTruthy();
    await r.unmount();
    mockAiOn = true;
    await renderScreen(<Subscription />);
    expect(screen.getByTestId('subscription-upgrade')).toBeTruthy();
  });

  it('keeps Manage and Restore for a subscriber where Voice Follow cannot run, with no Upgrade (F5)', async () => {
    mockVoiceFollowOk = false;
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    await renderScreen(<Subscription />);
    expect(screen.getByTestId('subscription-manage')).toBeTruthy();
    expect(screen.getByTestId('subscription-restore')).toBeTruthy();
    expect(screen.queryByTestId('subscription-upgrade')).toBeNull();
  });

  it('shows Upgrade and the free-take count once the recognizer comes back, without reopening', async () => {
    // iOS reports the recognizer unavailable for a while after a language change (CI: Hebrew 06 on 070d8a6).
    jest.useFakeTimers();
    try {
      mockVoiceFollowOk = false;
      await renderScreen(<Subscription />);
      expect(screen.queryByTestId('subscription-upgrade')).toBeNull();
      expect(screen.queryByTestId('subscription-free-takes')).toBeNull();
      mockVoiceFollowOk = true;
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      expect(screen.getByTestId('subscription-upgrade')).toBeTruthy();
      expect(screen.getByTestId('subscription-free-takes')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
