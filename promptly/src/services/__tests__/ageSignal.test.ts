import { AppState, Platform } from 'react-native';

import { AGE_SIGNAL_KEY, requestAgeSignalIfRequired } from '../ageSignal';
import { diagnosticsLog } from '../diagnosticsLog';

const mockStore = new Map<string, unknown>();
const mockKv = {
  get: jest.fn(async (k: string, fallback: unknown) => (mockStore.has(k) ? mockStore.get(k) : fallback)),
  set: jest.fn(async (k: string, v: unknown) => void mockStore.set(k, v)),
};
jest.mock('../db', () => ({ getRepositories: async () => ({ kv: mockKv }) }));

const mockNative = { isEligibleForAgeFeaturesAsync: jest.fn(), requestAgeRangeAsync: jest.fn() };
let mockPresent = true;
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: (name: string) => (name === 'ExpoAgeRange' && mockPresent ? mockNative : null),
}));
let mockRecording = false;
jest.mock('../../features/recording/orphanRecovery', () => ({ isAnyRecordingActive: () => mockRecording }));

let mockAppState = 'active';
Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => mockAppState });
const nativeError = (code: string) => Object.assign(new Error('x'), { code });

describe('requestAgeSignalIfRequired', () => {
  const os = Platform.OS;
  let record: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    mockStore.clear();
    mockPresent = true;
    mockRecording = false;
    mockAppState = 'active';
    Platform.OS = 'ios';
    mockNative.isEligibleForAgeFeaturesAsync.mockResolvedValue(true);
    mockNative.requestAgeRangeAsync.mockResolvedValue({ lowerBound: 13, upperBound: 15, ageRangeDeclaration: 'guardianDeclared' });
    record = jest.spyOn(diagnosticsLog, 'record').mockImplementation(() => {});
  });
  afterEach(() => {
    Platform.OS = os;
    record.mockRestore();
  });

  it('asks a covered user once, and keeps only that it asked: the age is not stored or logged', async () => {
    await requestAgeSignalIfRequired();
    expect(mockNative.requestAgeRangeAsync).toHaveBeenCalledWith({ threshold1: 13, threshold2: 16, threshold3: 18 });
    expect([...mockStore]).toEqual([[AGE_SIGNAL_KEY, { asked: true }]]);
    expect(record).not.toHaveBeenCalled();
    await requestAgeSignalIfRequired();
    expect(mockNative.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
  });

  it.each([false, null])('asks nothing when iOS says %s, and checks again at the next launch', async (eligible) => {
    mockNative.isEligibleForAgeFeaturesAsync.mockResolvedValue(eligible);
    await requestAgeSignalIfRequired();
    await requestAgeSignalIfRequired();
    expect(mockNative.isEligibleForAgeFeaturesAsync).toHaveBeenCalledTimes(2);
    expect(mockNative.requestAgeRangeAsync).not.toHaveBeenCalled();
    expect(mockStore.size).toBe(0);
  });

  it('takes a refusal as an answer: not logged, not asked again', async () => {
    mockNative.requestAgeRangeAsync.mockRejectedValue(nativeError('ERR_AGE_RANGE_USER_DECLINED'));
    await requestAgeSignalIfRequired();
    expect(mockStore.get(AGE_SIGNAL_KEY)).toEqual({ asked: true });
    expect(record).not.toHaveBeenCalled();
  });

  it('logs an unexpected failure without throwing, and tries again at the next launch', async () => {
    mockNative.requestAgeRangeAsync.mockRejectedValueOnce(new Error('no window'));
    await requestAgeSignalIfRequired();
    expect(record).toHaveBeenCalledWith('js', 'age_signal_failed', expect.any(Error));
    expect(mockStore.size).toBe(0);
    await requestAgeSignalIfRequired();
    expect(mockStore.get(AGE_SIGNAL_KEY)).toEqual({ asked: true });
  });

  it('stays quiet where the service is not available', async () => {
    mockNative.isEligibleForAgeFeaturesAsync.mockRejectedValue(nativeError('ERR_AGE_RANGE_NOT_AVAILABLE'));
    await requestAgeSignalIfRequired();
    expect(record).not.toHaveBeenCalled();
    expect(mockStore.size).toBe(0);
  });

  it('waits for the app to be in front', async () => {
    mockAppState = 'inactive';
    let change: (s: string) => void = () => {};
    const remove = jest.fn();
    const listen = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: typeof change) => {
      change = cb;
      return { remove };
    }) as never);
    const done = requestAgeSignalIfRequired();
    await new Promise((r) => setImmediate(r));
    change('background');
    expect(mockNative.requestAgeRangeAsync).not.toHaveBeenCalled();
    change('active');
    await done;
    expect(mockNative.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    listen.mockRestore();
  });

  it('never covers a take, never runs twice at once', async () => {
    mockRecording = true;
    await requestAgeSignalIfRequired();
    expect(mockNative.requestAgeRangeAsync).not.toHaveBeenCalled();
    mockRecording = false;
    await Promise.all([requestAgeSignalIfRequired(), requestAgeSignalIfRequired()]);
    expect(mockNative.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
  });

  it('does nothing on Android or without the native module', async () => {
    mockPresent = false;
    await requestAgeSignalIfRequired();
    mockPresent = true;
    Platform.OS = 'android';
    await requestAgeSignalIfRequired();
    expect(mockNative.isEligibleForAgeFeaturesAsync).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });
});

describe('the build settings it needs', () => {
  it('asks Apple for the entitlement, and leaves the package out of Android', () => {
    const { expo } = jest.requireActual('../../../app.json');
    expect(expo.ios.entitlements).toEqual({ 'com.apple.developer.declared-age-range': true });
    expect(jest.requireActual('../../../package.json').expo.autolinking.android.exclude).toEqual(['expo-age-range']);
  });
});
