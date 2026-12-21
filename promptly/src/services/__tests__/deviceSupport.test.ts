/* Device facts: a "no recognizer" answer is checked again, a "yes" is kept (bug hunt round 3, HE07-IOS-RETRY). */
const mockAvailable = jest.fn<boolean, []>();
const mockOnDevice = jest.fn<boolean, []>(() => true);

jest.mock('../diagnosticsOverrides', () => ({
  effectiveFlags: () => ({ voiceFollow: true, captions: true, burnIn: false, aiStudio: false }),
  effectiveIosVoiceFollowAudio: () => 'shared',
}));
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: () => mockAvailable(),
    supportsRecording: () => false,
    supportsOnDeviceRecognition: () => mockOnDevice(),
  },
}));
jest.mock('../nativeMedia', () => ({ PromptlyMedia: { isAvailable: () => true } }));

let now = 1_000_000;
beforeEach(() => {
  jest.resetModules();
  mockAvailable.mockReset();
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

const load = () => require('../deviceSupport') as typeof import('../deviceSupport');

it('checks again after a "no" where recognition is read, so Voice Follow shows up without a restart', () => {
  const { support } = load();
  mockAvailable.mockReturnValue(false);
  expect(support.voiceFollow()).toEqual({ ok: false, reason: 'no_recognizer' });
  mockAvailable.mockReturnValue(true);
  // Within the throttle the earlier answer is reused (the probe is a synchronous native call).
  now += 2_000;
  expect(support.voiceFollow().ok).toBe(false);
  now += 1_000;
  expect(support.voiceFollow().ok).toBe(true);
  expect(support.captions().ok).toBe(true);
  expect(mockAvailable).toHaveBeenCalledTimes(2);
});

it('does not probe again for callers that do not read recognition (deviceFacts, burn-in, audio plan)', () => {
  const { deviceFacts, support, audioPlan } = load();
  mockAvailable.mockReturnValue(false);
  deviceFacts();
  now += 60_000;
  deviceFacts();
  support.burnIn();
  audioPlan(true);
  expect(mockAvailable).toHaveBeenCalledTimes(1);
});

it('keeps a "yes" for the session and does not probe again', () => {
  const { deviceFacts, support } = load();
  mockAvailable.mockReturnValue(true);
  expect(deviceFacts().recognitionAvailable).toBe(true);
  mockAvailable.mockReturnValue(false);
  now += 60_000;
  expect(support.voiceFollow().ok).toBe(true);
  expect(deviceFacts().recognitionAvailable).toBe(true);
  expect(mockAvailable).toHaveBeenCalledTimes(1);
});

it('a probe that throws counts as "no" and is retried', () => {
  const { support, deviceFacts } = load();
  mockAvailable.mockImplementation(() => {
    throw new Error('native module missing');
  });
  expect(support.voiceFollow().ok).toBe(false);
  mockAvailable.mockReset().mockReturnValue(true);
  now += 3_000;
  expect(support.voiceFollow().ok).toBe(true);
  // The diagnostics screen reads deviceFacts(): it shows the updated answer too.
  expect(deviceFacts().recognitionAvailable).toBe(true);
});

// Android captions recognize a file, which only the on-device recognizer accepts (Android 13+).
it('does not offer Android captions where there is no on-device recognizer', () => {
  const { Platform } = require('react-native') as typeof import('react-native');
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
  mockAvailable.mockReturnValue(true);
  mockOnDevice.mockReturnValue(false);
  const { support, deviceFacts } = load();
  expect(deviceFacts().onDeviceRecognitionAvailable).toBe(false);
  expect(support.captions()).toEqual({ ok: false, reason: 'no_on_device_recognizer' });
});

it('an on-device probe that throws counts as "no"', () => {
  mockAvailable.mockReturnValue(true);
  mockOnDevice.mockImplementation(() => {
    throw new Error('native module missing');
  });
  expect(load().deviceFacts().onDeviceRecognitionAvailable).toBe(false);
  mockOnDevice.mockReset().mockReturnValue(true);
});
