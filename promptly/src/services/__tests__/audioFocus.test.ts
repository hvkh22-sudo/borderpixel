/* Android recording audio focus: Android-only, idempotent, never throws, degrades on old builds. */
import { Platform } from 'react-native';

const mockNative = {
  requestRecordingAudioFocus: jest.fn(() => true) as jest.Mock | undefined,
  abandonRecordingAudioFocus: jest.fn(() => true) as jest.Mock | undefined,
};
const mockAvailable = { value: true };

jest.mock('expo', () => ({ requireOptionalNativeModule: () => (mockAvailable.value ? mockNative : null) }));
jest.mock('../files', () => ({ exportsDir: () => ({ uri: 'file:///cache/exports/' }), isInsideRecordings: () => false }));

function load(available = true): typeof import('../audioFocus') {
  mockAvailable.value = available;
  let mod!: typeof import('../audioFocus');
  jest.isolateModules(() => {
    mod = require('../audioFocus');
  });
  return mod;
}

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockNative.requestRecordingAudioFocus = jest.fn(() => true);
  mockNative.abandonRecordingAudioFocus = jest.fn(() => true);
});

afterEach(() => jest.restoreAllMocks());

describe('recordingAudioFocus (Android)', () => {
  it('requests once and abandons once, however often it is called', () => {
    const { recordingAudioFocus } = load();
    expect(recordingAudioFocus.request()).toBe(true);
    expect(recordingAudioFocus.request()).toBe(true);
    expect(mockNative.requestRecordingAudioFocus).toHaveBeenCalledTimes(1);
    recordingAudioFocus.abandon();
    recordingAudioFocus.abandon();
    expect(mockNative.abandonRecordingAudioFocus).toHaveBeenCalledTimes(1);
    // A later take asks again.
    recordingAudioFocus.request();
    expect(mockNative.requestRecordingAudioFocus).toHaveBeenCalledTimes(2);
  });

  it('abandon without a request does nothing', () => {
    const { recordingAudioFocus } = load();
    recordingAudioFocus.abandon();
    expect(mockNative.abandonRecordingAudioFocus).not.toHaveBeenCalled();
  });

  it('a denied request (a phone call holds focus) still releases the pending request at the end', () => {
    mockNative.requestRecordingAudioFocus = jest.fn(() => false);
    const { recordingAudioFocus } = load();
    expect(recordingAudioFocus.request()).toBe(false);
    recordingAudioFocus.abandon();
    expect(mockNative.abandonRecordingAudioFocus).toHaveBeenCalledTimes(1);
  });

  it('swallows native errors: a take never fails over audio focus', () => {
    mockNative.requestRecordingAudioFocus = jest.fn(() => {
      throw new Error('no audio service');
    });
    mockNative.abandonRecordingAudioFocus = jest.fn(() => {
      throw new Error('no audio service');
    });
    const { recordingAudioFocus } = load();
    expect(recordingAudioFocus.request()).toBe(false);
    expect(() => recordingAudioFocus.abandon()).not.toThrow();
  });

  it('is a no-op in builds without the native functions or module', () => {
    mockNative.requestRecordingAudioFocus = undefined;
    mockNative.abandonRecordingAudioFocus = undefined;
    expect(load().recordingAudioFocus.request()).toBe(false);
    expect(() => load().recordingAudioFocus.abandon()).not.toThrow();
    const noModule = load(false).recordingAudioFocus;
    expect(noModule.request()).toBe(false);
    expect(() => noModule.abandon()).not.toThrow();
  });
});

describe('recordingAudioFocus (iOS)', () => {
  it('never calls the native module', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { recordingAudioFocus } = load();
    expect(recordingAudioFocus.request()).toBe(false);
    recordingAudioFocus.abandon();
    expect(mockNative.requestRecordingAudioFocus).not.toHaveBeenCalled();
    expect(mockNative.abandonRecordingAudioFocus).not.toHaveBeenCalled();
  });
});
