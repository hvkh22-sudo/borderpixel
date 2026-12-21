/* Sheets and keyboard screens lift their content above the soft keyboard on iOS and on Android 11+.
   The app window is edge-to-edge on every Android version (Expo SDK 58 forces edgeToEdgeEnabled=true, and
   React Native then calls enableEdgeToEdge()), and from Android 11 (API 30) SOFT_INPUT_ADJUST_RESIZE no
   longer shrinks such a window: without behavior="padding" the inputs and bottom buttons end up under the
   keyboard. Android 10 and below keep the legacy resize, so padding there would lift the content twice. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Keyboard, Platform, StyleSheet, Text } from 'react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { Screen } from '../Screen';
import { Sheet } from '../Sheet';

type Listener = (e: unknown) => void;
type Node = { type: unknown; props: Record<string, unknown>; parent: Node | null };
let listeners: Record<string, Listener[]>;
const originalOS = Platform.OS;
const originalVersion = Platform.Version;

beforeEach(() => {
  listeners = {};
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
    (listeners[event] ??= []).push(cb);
    return { remove: () => undefined };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  Object.defineProperty(Platform, 'Version', { value: originalVersion, configurable: true });
  jest.restoreAllMocks();
});

const setOS = (os: 'ios' | 'android', version: number | string = os === 'ios' ? '18.0' : 36) => {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  Object.defineProperty(Platform, 'Version', { value: version, configurable: true });
};

const ancestors = (n: Node | null): Node[] => (n ? [n, ...ancestors(n.parent)] : []);
const paddingBottom = (n: Node) => (StyleSheet.flatten(n.props.style as never) as { paddingBottom?: number } | undefined)?.paddingBottom;

/** Lays the views out on an 800pt-tall screen, then shows a 300pt keyboard; returns how much the bottom padding above the child grew. */
async function showKeyboard(childId: string) {
  const chain = ancestors(screen.getByTestId(childId) as unknown as Node);
  for (const n of chain) {
    if (typeof n.props.onLayout === 'function') {
      await act(async () => {
        fireEvent(n as never, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } }, persist: () => undefined });
      });
    }
  }
  const before = chain.map((n) => paddingBottom(n) ?? 0);
  const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
  const event = { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 }, duration: 0, easing: 'keyboard' };
  await act(async () => {
    for (const l of listeners[showEvent] ?? []) l(event);
  });
  // Re-read the chain: the keyboard-avoiding view re-renders with new props.
  const after = ancestors(screen.getByTestId(childId) as unknown as Node).map((n) => paddingBottom(n) ?? 0);
  return Math.max(0, ...after.map((p, i) => p - (before[i] ?? 0)));
}

describe.each([
  ['android 11', 'android', 30],
  ['android 14', 'android', 34],
  ['android 15', 'android', 35],
  ['android 16', 'android', 36],
  ['ios', 'ios', '18.0'],
] as const)('on %s', (_label, os, version) => {
  beforeEach(() => setOS(os, version));

  it('a sheet pads its content above the keyboard', async () => {
    await renderScreen(
      <Sheet visible onClose={() => undefined} title="T">
        <Text testID="sheet-child">c</Text>
      </Sheet>,
    );
    expect(await showKeyboard('sheet-child')).toBeGreaterThan(0);
  });

  it('a keyboard screen pads its content above the keyboard', async () => {
    await renderScreen(
      <Screen keyboard footer={<Text testID="foot">f</Text>}>
        <Text testID="body">b</Text>
      </Screen>,
    );
    expect(await showKeyboard('foot')).toBeGreaterThan(0);
  });
});

describe('on android 10 and below', () => {
  beforeEach(() => setOS('android', 29));

  it('leaves the resize to the OS in sheets and keyboard screens', async () => {
    await renderScreen(
      <Sheet visible onClose={() => undefined} title="T">
        <Text testID="sheet-child">c</Text>
      </Sheet>,
    );
    expect(await showKeyboard('sheet-child')).toBe(0);
  });

  it('leaves the resize to the OS on a keyboard screen', async () => {
    await renderScreen(
      <Screen keyboard footer={<Text testID="foot">f</Text>}>
        <Text testID="body">b</Text>
      </Screen>,
    );
    expect(await showKeyboard('foot')).toBe(0);
  });
});
