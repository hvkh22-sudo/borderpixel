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

  it('pads on edge-to-edge Android (API 35 and later)', () => {
    set('android', 35);
    expect(keyboardAvoidBehavior()).toBe('padding');
    set('android', 36);
    expect(keyboardAvoidBehavior()).toBe('padding');
  });

  it('leaves the resize to the OS on Android 14 and below', () => {
    set('android', 34);
    expect(keyboardAvoidBehavior()).toBeUndefined();
    set('android', 29);
    expect(keyboardAvoidBehavior()).toBeUndefined();
  });
});
