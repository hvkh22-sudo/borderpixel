/* Paywall: restore purchases and the "already Pro" states (purchases service mocked). */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockFetchPackages = jest.fn();
const mockRestore = jest.fn();
const mockTrack = jest.fn();
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetchPackages(),
  purchase: jest.fn(),
  restore: () => mockRestore(),
}));
let mockBurnInOk = false;
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: mockBurnInOk }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: (e: unknown) => mockTrack(e) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;

const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } };
const lifetime = { identifier: 'l', product: { priceString: '$59.99', price: 59.99 } };
const info = (active: Record<string, { isActive: boolean; productIdentifier: string; willRenew?: boolean; expirationDate?: string | null }>, nonSub: string[] = []) => ({
  entitlements: { active },
  nonSubscriptionProductIds: nonSub,
});

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.getState().setAccess(FREE_ACCESS);
  useAccess.setState({ proGrantedAt: null });
  mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime });
});

describe('Paywall restore', () => {
  it('restores an active subscription and says so', async () => {
    mockRestore.mockResolvedValue(info({ pro: { isActive: true, productIdentifier: 'promptly_pro_monthly', willRenew: true, expirationDate: null } }));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    // The paywall closes on success, so the result is announced rather than shown on it.
    await waitFor(() => expect(announce).toHaveBeenCalledWith('Purchases restored'));
    expect(useAccess.getState().access).toMatchObject({ isPro: true, source: 'subscription' });
    expect(mockTrack).toHaveBeenCalledWith({ name: 'purchase_restored', found: true });
  });

  it('closes the paywall after announcing a restore that found Pro', async () => {
    const { router } = require('expo-router');
    const order: string[] = [];
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation((m: string) => void order.push(`announce:${m}`));
    (router.back as jest.Mock).mockImplementation(() => void order.push('back'));
    mockRestore.mockResolvedValue(info({ pro: { isActive: true, productIdentifier: 'promptly_lifetime' } }, ['promptly_lifetime']));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => expect(order).toEqual(['announce:Purchases restored', 'back']));
    expect(useAccess.getState().access).toMatchObject({ isPro: true, source: 'lifetime' });
  });

  it('stays open when the restore found nothing', async () => {
    const { router } = require('expo-router');
    mockRestore.mockResolvedValue(info({}));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await screen.findByTestId('paywall-message');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('says nothing was found when the store has no purchases', async () => {
    mockRestore.mockResolvedValue(info({}));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent('No previous purchases found');
    expect(useAccess.getState().access.isPro).toBe(false);
    expect(mockTrack).toHaveBeenCalledWith({ name: 'purchase_restored', found: false });
  });

  it('says purchases could not be checked when they are not set up, without claiming nothing was found', async () => {
    mockRestore.mockResolvedValue(null);
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent(/^We couldn’t check your purchases right now/);
    expect(mockTrack).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'purchase_restored' }));
  });

  it('says purchases could not be checked when the store call fails, and re-enables the button', async () => {
    mockRestore.mockRejectedValue(new Error('network'));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    expect(await screen.findByTestId('paywall-message')).toHaveTextContent(/^We couldn’t check your purchases right now/);
    await waitFor(() => expect(screen.getByTestId('paywall-restore')).not.toBeDisabled());
  });

  // VoiceOver hears the message only through useAnnounce, which skips an unchanged string.
  // The store answers later (a network call), as on a device: the cleared message renders in between.
  const later = (v: unknown) => () => mockRestore.mockImplementation(() => new Promise((r) => setTimeout(() => r(v), 10)));
  it.each([
    ['nothing found', later(info({})), 'No previous purchases found'],
    ['purchases unavailable', later(null), 'We couldn’t check your purchases right now. Please try again later.'],
  ])('announces a second identical restore result (%s) again', async (_name, arrange, text) => {
    const { Platform } = require('react-native');
    const os = Platform.OS;
    Platform.OS = 'ios';
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    try {
      arrange();
      await renderScreen(<Paywall />);
      await screen.findByLabelText('Monthly, $4.99/month');
      await fireEvent.press(screen.getByTestId('paywall-restore'));
      await waitFor(() => expect(said.mock.calls.filter(([m]) => m === text)).toHaveLength(1));
      await waitFor(() => expect(screen.getByTestId('paywall-restore')).not.toBeDisabled());
      await fireEvent.press(screen.getByTestId('paywall-restore'));
      await waitFor(() => expect(said.mock.calls.filter(([m]) => m === text)).toHaveLength(2));
    } finally {
      Platform.OS = os;
      said.mockRestore();
    }
  });

  it('keeps an existing Pro state when restore cannot reach the store', async () => {
    useAccess.getState().setAccess({ ...FREE_ACCESS, isPro: true, source: 'subscription', productId: 'promptly_pro_monthly' });
    mockRestore.mockRejectedValue(new Error('network'));
    await renderScreen(<Paywall />);
    await fireEvent.press(await screen.findByTestId('paywall-restore'));
    await screen.findByTestId('paywall-message');
    expect(useAccess.getState().access.isPro).toBe(true);
  });
});

describe('Paywall for people who already have Pro', () => {
  it('lifetime owners see no plans to buy', async () => {
    useAccess.getState().setAccess({ ...FREE_ACCESS, isPro: true, source: 'lifetime', productId: 'promptly_lifetime' });
    await renderScreen(<Paywall />);
    await waitFor(() => expect(mockFetchPackages).toHaveBeenCalled());
    expect(screen.queryByLabelText(/^Monthly/)).toBeNull();
    expect(screen.queryByLabelText(/^Lifetime/)).toBeNull();
  });

  it('subscribers see only lifetime, not another subscription', async () => {
    useAccess.getState().setAccess({ ...FREE_ACCESS, isPro: true, source: 'subscription', productId: 'promptly_pro_monthly' });
    await renderScreen(<Paywall />);
    expect(await screen.findByLabelText(/^Lifetime/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Monthly/)).toBeNull();
  });
});

describe('Paywall benefits', () => {
  afterEach(() => {
    mockBurnInOk = false;
  });

  it('does not sell caption styles when burn-in is off (launch build)', async () => {
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    expect(screen.getByText('Unlimited Voice Follow')).toBeTruthy();
    expect(screen.queryByText('All caption styles + word highlighting')).toBeNull();
  });

  it('does not sell caption styles when burn-in works either (F7: they are free)', async () => {
    mockBurnInOk = true;
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    expect(screen.getByText('Unlimited Voice Follow')).toBeTruthy();
    expect(screen.queryByText('All caption styles + word highlighting')).toBeNull();
  });
});

// Studio tells a just-upgraded user the plan is activating (the AI server can still see Free briefly),
// so the paywall records when a purchase or restore granted Pro in this session.
describe('Paywall records when Pro was granted', () => {
  const proInfo = info({ pro: { isActive: true, productIdentifier: 'promptly_pro_monthly', willRenew: true, expirationDate: null } });

  it('after a purchase', async () => {
    const { purchase } = require('../../services/purchases');
    (purchase as jest.Mock).mockResolvedValue({ status: 'purchased', info: proInfo });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    const before = Date.now();
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(useAccess.getState().proGrantedAt).not.toBeNull());
    expect(useAccess.getState().proGrantedAt).toBeGreaterThanOrEqual(before);
  });

  it('after a restore that found Pro, and not after one that found nothing', async () => {
    mockRestore.mockResolvedValue(info({}));
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await screen.findByTestId('paywall-message');
    expect(useAccess.getState().proGrantedAt).toBeNull();

    mockRestore.mockResolvedValue(proInfo);
    await fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => expect(useAccess.getState().proGrantedAt).not.toBeNull());
  });
});
