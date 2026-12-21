import { Platform } from 'react-native';

import { keyboardAvoidBehavior } from '../keyboardBehavior';

const originalOS = Platform.OS;
const originalVersion = Platform.Version;
const set = (os: string, version: unknown) => {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  Object.defineProperty(Platform, 'Version', { value: version, configurable: true });
};

afterEach(() => set(originalOS, originalVersion));

describe('keyboardAvoidBehavior', () => {
  it('pads on iOS', () => {
    set('ios', '18.0');
    expect(keyboardAvoidBehavior()).toBe('padding');
  });

  // Edge-to-edge is always on in this app (Expo SDK 58 forces edgeToEdgeEnabled=true), and from
  // Android 11 (API 30) an edge-to-edge window is no longer resized under adjustResize.
  it('pads on Android 11 and later (API 30+), where the edge-to-edge window is not resized', () => {
    for (const version of [30, 33, 34, 35, 36]) {
      set('android', version);
      expect(keyboardAvoidBehavior()).toBe('padding');
    }
  });

  it('leaves the resize to the OS on Android 10 and below (API 29-)', () => {
    set('android', 29);
    expect(keyboardAvoidBehavior()).toBeUndefined();
    set('android', 24);
    expect(keyboardAvoidBehavior()).toBeUndefined();
  });
});
