import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { useKeyboardVisible } from '../useKeyboardVisible';

type Listener = () => void;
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

const emit = (event: string) => act(() => (listeners[event] ?? []).forEach((l) => l()));

it.each([
  ['ios', 'keyboardWillShow', 'keyboardWillHide'],
  ['android', 'keyboardDidShow', 'keyboardDidHide'],
] as const)('on %s follows %s / %s and unsubscribes on unmount', async (os, showEvent, hideEvent) => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try {
    const { result, unmount } = await renderHook(() => useKeyboardVisible());
    expect(result.current).toBe(false);
    await emit(showEvent);
    expect(result.current).toBe(true);
    await emit(hideEvent);
    expect(result.current).toBe(false);
    await unmount();
    expect(removed.sort()).toEqual([hideEvent, showEvent].sort());
  } finally {
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  }
});

it('starts as visible when the keyboard is already up', async () => {
  (Keyboard.isVisible as jest.Mock).mockReturnValue(true);
  const { result } = await renderHook(() => useKeyboardVisible());
  expect(result.current).toBe(true);
});
