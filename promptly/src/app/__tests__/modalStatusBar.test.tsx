/**
 * @jest-environment node
 */
/* The paywall and AI Studio open as iOS page sheets: the band above the sheet is black there, so in
 * Light appearance the root layout's dark status bar icons vanished. Each asks for light icons on iOS
 * while focused; on Android (a full-screen themed modal) it follows the theme. */
import { act, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockFocused = { value: true };
const mockAi = { on: true };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/ai', () => ({
  ...jest.requireActual('../../services/ai'),
  aiAvailable: () => mockAi.on,
  runStudio: jest.fn(),
}));
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => Promise.resolve({ monthly: null, annual: null, lifetime: null }),
  purchase: jest.fn(),
  restore: jest.fn(),
}));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => mockFocused.value,
  Stack: { Screen: () => null },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
// A host stand-in that exposes the style each mounted StatusBar asks for (as in record.test.tsx).
jest.mock('expo-status-bar', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { StatusBar: (props: { style?: string }) => React.createElement(View, { testID: 'status-bar', barStyle: props.style } as object) };
});

const Paywall = require('../paywall').default;
const Studio = require('../studio').default;

const barStyles = () => screen.queryAllByTestId('status-bar').map((n) => n.props.barStyle as string | undefined);

let os: typeof Platform.OS;
const setPad = (pad: boolean) => Object.defineProperty(Platform, 'isPad', { value: pad, configurable: true });
beforeEach(async () => {
  os = Platform.OS;
  setPad(false);
  mockRepos = await createRepos();
  mockFocused.value = true;
  mockAi.on = true;
  useAccess.getState().setAccess(FREE_ACCESS);
  useSettings.getState().hydrate({ onboardingDone: true, aiConsent: true });
  useSettings.getState().set({ appearance: 'light' });
});
afterEach(() => {
  Platform.OS = os;
  setPad(false);
});

const screens: [string, () => React.ReactElement][] = [
  ['paywall', () => <Paywall />],
  ['AI Studio', () => <Studio />],
  ['AI Studio (version history only)', () => ((mockAi.on = false), <Studio />)],
  ['AI Studio (consent)', () => (useSettings.getState().set({ aiConsent: false }), <Studio />)],
];

describe.each(screens)('%s: status bar', (_name, ui) => {
  it('asks for light icons on iOS in Light appearance (black band above the page sheet)', async () => {
    Platform.OS = 'ios';
    await renderScreen(ui());
    expect(barStyles()).toEqual(['light']);
  });

  it('follows the theme on iPad, where the sheet is a card over the dimmed screen', async () => {
    Platform.OS = 'ios';
    setPad(true);
    await renderScreen(ui());
    expect(barStyles()).toEqual(['dark']);
  });

  it('follows the theme on Android: dark icons in Light appearance', async () => {
    Platform.OS = 'android';
    await renderScreen(ui());
    expect(barStyles()).toEqual(['dark']);
  });

  it('follows the theme on Android: light icons in Dark appearance', async () => {
    Platform.OS = 'android';
    useSettings.getState().set({ appearance: 'dark' });
    await renderScreen(ui());
    expect(barStyles()).toEqual(['light']);
  });

  it('gives the status bar back while another screen is on top', async () => {
    Platform.OS = 'ios';
    mockFocused.value = false;
    await renderScreen(ui());
    await act(async () => {});
    expect(barStyles()).toEqual([]);
  });
});
