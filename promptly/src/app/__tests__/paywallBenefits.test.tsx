/* Paywall: sells only what works in this build and on this device (launch build review 2026-12-13). */
import { screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

const mockParams: { trigger?: string } = {};
const mockSupport = { burnIn: true, voiceFollow: true };
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => Promise.resolve({ monthly: { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } }, annual: null, lifetime: null }),
  purchase: jest.fn(),
  restore: jest.fn(),
}));
jest.mock('../../services/ai', () => ({ aiAvailable: () => false }));
jest.mock('../../services/deviceSupport', () => ({
  support: {
    burnIn: () => (mockSupport.burnIn ? { ok: true } : { ok: false, reason: 'flag_off' }),
    voiceFollow: () => (mockSupport.voiceFollow ? { ok: true } : { ok: false, reason: 'os_too_old' }),
    captions: () => ({ ok: true }),
  },
}));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));

const Paywall = require('../paywall').default;

beforeEach(() => {
  useAccess.getState().setAccess(FREE_ACCESS);
  mockSupport.burnIn = true;
  mockSupport.voiceFollow = true;
  delete mockParams.trigger;
});

async function open() {
  await renderScreen(<Paywall />);
  await screen.findByLabelText('Monthly, $4.99/month');
}

describe('Paywall benefits', () => {
  it('never lists "Advanced display and recording options": no option is behind Pro', async () => {
    await open();
    expect(screen.queryByText('Advanced display and recording options')).toBeNull();
  });

  // F7: Pro is unlimited Voice Follow everywhere; caption styles and word highlight are free.
  it('lists Voice Follow and never caption styles, even where burn-in works', async () => {
    await open();
    expect(screen.getByText('Unlimited Voice Follow')).toBeTruthy();
    expect(screen.queryByText('All caption styles + word highlighting')).toBeNull();
  });

  it('does not sell Voice Follow on a device that cannot run it', async () => {
    mockSupport.voiceFollow = false;
    await renderScreen(<Paywall />);
    expect(screen.queryByText('Unlimited Voice Follow')).toBeNull();
  });

  // Bug hunt 2026-12-20: with no benefit left the paywall still sold Pro (guideline 3.1 risk).
  it('sells nothing where no Pro benefit works, and says why (Restore stays)', async () => {
    mockSupport.voiceFollow = false;
    await renderScreen(<Paywall />);
    expect(screen.getByTestId('paywall-no-benefits')).toHaveTextContent(/nothing to buy here/);
    // F5: not a disabled purchase button, none at all.
    expect(screen.queryByTestId('paywall-subscribe')).toBeNull();
    expect(screen.getByTestId('paywall-restore')).not.toBeDisabled();
  });

  it('shows no such note and keeps buying possible where Voice Follow works', async () => {
    await open();
    expect(screen.queryByTestId('paywall-no-benefits')).toBeNull();
    expect(screen.getByTestId('paywall-subscribe')).not.toBeDisabled();
  });

  it.each([
    ['captionStyle', true],
    ['captionWordHighlight', true],
    ['captionStyle', false],
    ['captionWordHighlight', false],
  ])('a stale %s link (burn-in %s) opens with the general headline: nothing caption-related is Pro', async (trigger, burnIn) => {
    mockSupport.burnIn = burnIn;
    mockParams.trigger = trigger;
    await open();
    expect(screen.queryByText(/is part of Pro/)).toBeNull();
    expect(screen.getByText('Record with confidence, every time.')).toBeTruthy();
  });
});
