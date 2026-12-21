import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { useKeyboardHeight } from '../useKeyboardHeight';

type Listener = (e?: unknown) => void;
let listeners: Record<string, Listener[]>;
const removed: string[] = [];

beforeEach(() => {
  listeners = {};
  removed.length = 0;
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
    (listeners[event] ??= []).push(cb);
    return { remove: () => removed.push(event) };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => jest.restoreAllMocks());

const emit = (event: string, e?: unknown) => act(() => (listeners[event] ?? []).forEach((l) => l(e)));
const shown = (height: number) => ({ endCoordinates: { height, screenX: 0, screenY: 500, width: 400 } });

it.each([
  ['ios', 'keyboardWillShow', 'keyboardWillHide'],
  ['android', 'keyboardDidShow', 'keyboardDidHide'],
] as const)('on %s follows %s / %s and unsubscribes on unmount', async (os, showEvent, hideEvent) => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try {
    const { result, unmount } = await renderHook(() => useKeyboardHeight());
    expect(result.current).toBe(0);
    await emit(showEvent, shown(300));
    expect(result.current).toBe(300);
    await emit(hideEvent);
    expect(result.current).toBe(0);
    await unmount();
    expect(removed.sort()).toEqual([hideEvent, showEvent].sort());
  } finally {
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  }
});

it('starts at the current height when the keyboard is already up', async () => {
  (Keyboard.isVisible as jest.Mock).mockReturnValue(true);
  jest.spyOn(Keyboard, 'metrics').mockReturnValue({ height: 280, screenX: 0, screenY: 520, width: 400 });
  const { result } = await renderHook(() => useKeyboardHeight());
  expect(result.current).toBe(280);
});
