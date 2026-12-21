import { act, renderHook } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { screenOrientation, useScreenOrientation } from '../useScreenOrientation';

type Size = { width: number; height: number; scale: number; fontScale: number };
type ChangeHandler = (dims: { window: Size; screen: Size }) => void;

const size = (width: number, height: number): Size => ({ width, height, scale: 3, fontScale: 1 });

let screenSize: Size;
let windowSize: Size;
let handlers: ChangeHandler[];
let removed: number;

beforeEach(() => {
  screenSize = size(390, 844);
  windowSize = size(390, 844);
  handlers = [];
  removed = 0;
  jest.spyOn(Dimensions, 'get').mockImplementation(((dim: 'window' | 'screen') => (dim === 'screen' ? screenSize : windowSize)) as typeof Dimensions.get);
  jest.spyOn(Dimensions, 'addEventListener').mockImplementation(((_type: 'change', cb: ChangeHandler) => {
    handlers.push(cb);
    return { remove: () => removed++ };
  }) as unknown as typeof Dimensions.addEventListener);
});

afterEach(() => jest.restoreAllMocks());

const rotate = (next: Size) =>
  act(() => {
    screenSize = next;
    handlers.forEach((h) => h({ window: windowSize, screen: next }));
  });

describe('screenOrientation', () => {
  it('is landscape only when the screen is wider than tall', () => {
    expect(screenOrientation(390, 844)).toBe('portrait');
    expect(screenOrientation(844, 390)).toBe('landscape');
    // A square screen (or an unknown 0 x 0 one) counts as upright.
    expect(screenOrientation(600, 600)).toBe('portrait');
    expect(screenOrientation(0, 0)).toBe('portrait');
  });
});

describe('useScreenOrientation', () => {
  it('follows the SCREEN, not the window: a wide split-screen window on an upright phone is portrait', async () => {
    windowSize = size(844, 300);
    screenSize = size(390, 844);
    const { result } = await renderHook(() => useScreenOrientation());
    expect(result.current).toBe('portrait');
  });

  it('a tall window on a sideways screen is landscape', async () => {
    windowSize = size(300, 390);
    screenSize = size(844, 390);
    const { result } = await renderHook(() => useScreenOrientation());
    expect(result.current).toBe('landscape');
  });

  it('updates when the screen rotates and unsubscribes on unmount', async () => {
    const { result, unmount } = await renderHook(() => useScreenOrientation());
    expect(result.current).toBe('portrait');
    await rotate(size(844, 390));
    expect(result.current).toBe('landscape');
    await rotate(size(390, 844));
    expect(result.current).toBe('portrait');
    await unmount();
    expect(handlers.length).toBeGreaterThan(0);
    expect(removed).toBe(handlers.length);
  });

  it('a window resize alone (split-screen divider dragged wide) keeps the orientation', async () => {
    const { result } = await renderHook(() => useScreenOrientation());
    await act(() => {
      windowSize = size(844, 300);
      handlers.forEach((h) => h({ window: windowSize, screen: screenSize }));
    });
    expect(result.current).toBe('portrait');
  });
});
