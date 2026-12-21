/**
 * @jest-environment node
 */
/* Library search with the keyboard up, and the bottom safe area on Home, Takes and the Library.
 * With the search field focused, the first tap on a result (or its "...") only dismissed the keyboard,
 * and the last results stayed under the keyboard (iOS, and Android 11+ where the edge-to-edge window is not resized). On edge-to-edge
 * Android with 3-button navigation (iPhone: home indicator), the last rows of Home and Takes and the
 * Library's Undo button sat under the navigation bar. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Keyboard, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';
import { spacing } from '../../theme/tokens';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/recordings/${name}`, exists: true }),
  exportsDir: () => ({ uri: 'file:///cache/exports' }),
  fileSizeAt: () => 1000,
  deleteRecordingFile: jest.fn(),
  availableBytes: () => Number.MAX_SAFE_INTEGER,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

const BOTTOM = 48;
const metrics = { frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 24, left: 0, right: 0, bottom: BOTTOM } };

function renderWithInsets(ui: ReactElement) {
  return renderScreen(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
}

const paddingBottom = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.contentContainerStyle).paddingBottom as number;

const originalOS = Platform.OS;
const originalVersion = Platform.Version;
function setPlatform(os: 'ios' | 'android', version: number | string) {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  Object.defineProperty(Platform, 'Version', { value: version, configurable: true });
}

type Listener = (e?: unknown) => void;
let listeners: Record<string, Listener[]>;

beforeEach(async () => {
  mockRepos = await createRepos();
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
  listeners = {};
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
    (listeners[event] ??= []).push(cb);
    return { remove: () => {} };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => {
  setPlatform(originalOS as 'ios', originalVersion);
  jest.restoreAllMocks();
});

const emit = (event: string, e?: unknown) => act(() => (listeners[event] ?? []).forEach((l) => l(e)));
const keyboardEvent = (height: number) => ({ endCoordinates: { height, screenX: 0, screenY: 800 - height, width: 400 } });

const Library = () => {
  const Screen = require('../scripts/index').default;
  return <Screen />;
};

describe('Library', () => {
  it('lets the first tap on a result land while the search keyboard is up', async () => {
    await mockRepos.scripts.create({ title: 'Hook ideas', body: 'stop scrolling now' });
    await renderWithInsets(<Library />);
    await screen.findByTestId('library-script-item');
    const list = screen.getByTestId('library-list');
    expect(list.props.keyboardShouldPersistTaps).toBe('handled');
    expect(list.props.keyboardDismissMode).toBe('on-drag');
  });

  it('keeps the last results above the bottom inset, and above the keyboard while it is up (iOS)', async () => {
    setPlatform('ios', '18.0');
    await mockRepos.scripts.create({ title: 'Hook ideas', body: 'stop scrolling now' });
    await renderWithInsets(<Library />);
    await screen.findByTestId('library-script-item');
    const base = paddingBottom('library-list');
    expect(base).toBeGreaterThanOrEqual(120 + BOTTOM);

    await emit('keyboardWillShow', keyboardEvent(320));
    expect(paddingBottom('library-list')).toBeGreaterThanOrEqual(120 + 320);
    await emit('keyboardWillHide', keyboardEvent(0));
    expect(paddingBottom('library-list')).toBe(base);
  });

  it.each([34, 35])('adds the keyboard on edge-to-edge Android (API %i), where the window no longer resizes', async (api) => {
    setPlatform('android', api);
    await mockRepos.scripts.create({ title: 'Hook ideas', body: 'stop scrolling now' });
    await renderWithInsets(<Library />);
    await screen.findByTestId('library-script-item');
    await emit('keyboardDidShow', keyboardEvent(300));
    // Android reports the keyboard without the navigation bar under it, so both are added.
    expect(paddingBottom('library-list')).toBe(120 + 300 + BOTTOM);
  });

  it('does not add the keyboard on Android 10 and below (API 29), where the window resizes itself', async () => {
    setPlatform('android', 29);
    await mockRepos.scripts.create({ title: 'Hook ideas', body: 'stop scrolling now' });
    await renderWithInsets(<Library />);
    await screen.findByTestId('library-script-item');
    const base = paddingBottom('library-list');
    await emit('keyboardDidShow', keyboardEvent(300));
    expect(paddingBottom('library-list')).toBe(base);
  });

  it('lifts the Undo snackbar above the bottom inset', async () => {
    await mockRepos.scripts.create({ title: 'Hook ideas', body: 'stop scrolling now' });
    await renderWithInsets(<Library />);
    const row = await screen.findByTestId('library-script-item');
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    const snackbar = await screen.findByTestId('library-undo-snackbar');
    expect(StyleSheet.flatten(snackbar.props.style).bottom).toBe(spacing.xxl + BOTTOM);
  });
});

describe('Home', () => {
  it('pads the scroll content by the bottom inset', async () => {
    const Home = require('../index').default;
    await renderWithInsets(<Home />);
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeTruthy());
    expect(paddingBottom('home-scroll')).toBe(spacing.lg + BOTTOM);
  });
});

describe('Takes', () => {
  it('pads the list content by the bottom inset', async () => {
    await mockRepos.recordings.add({ scriptId: null, fileName: 'a.mp4', durationMs: 5000, width: 1080, height: 1920, status: 'ready', createdAt: 1_700_000_000_000 });
    const Takes = require('../takes').default;
    await renderWithInsets(<Takes />);
    await screen.findByTestId('takes-item');
    expect(paddingBottom('takes-list')).toBe(spacing.lg + BOTTOM);
  });
});
