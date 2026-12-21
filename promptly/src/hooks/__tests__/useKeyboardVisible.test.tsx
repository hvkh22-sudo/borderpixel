import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { useKeyboard, useKeyboardVisible } from '../useKeyboardVisible';

type Listener = (e?: { endCoordinates: { height: number } }) => void;
let listeners: Record<string, Listener[]>;
const removed: string[] = [];

beforeEach(() => {
  listeners = {};
  removed.length = 0;
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  jest.spyOn(Keyboard, 'metrics').mockReturnValue(undefined);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
    (listeners[event] ??= []).push(cb);
    return { remove: () => removed.push(event) };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => jest.restoreAllMocks());

const emit = (event: string, height?: number) =>
  act(() => (listeners[event] ?? []).forEach((l) => l(height === undefined ? undefined : { endCoordinates: { height } })));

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

it.each([
  ['ios', 'keyboardWillShow', 'keyboardWillHide'],
  ['android', 'keyboardDidShow', 'keyboardDidHide'],
] as const)('on %s reports the keyboard height from %s and 0 after %s', async (os, showEvent, hideEvent) => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try {
    const { result } = await renderHook(() => useKeyboard());
    expect(result.current).toEqual({ visible: false, height: 0 });
    await emit(showEvent, 275);
    expect(result.current).toEqual({ visible: true, height: 275 });
    await emit(hideEvent);
    expect(result.current).toEqual({ visible: false, height: 0 });
  } finally {
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  }
});

it('starts with the height of a keyboard that is already up', async () => {
  (Keyboard.isVisible as jest.Mock).mockReturnValue(true);
  (Keyboard.metrics as jest.Mock).mockReturnValue({ screenX: 0, screenY: 365, width: 360, height: 275 });
  const { result } = await renderHook(() => useKeyboard());
  expect(result.current).toEqual({ visible: true, height: 275 });
});
