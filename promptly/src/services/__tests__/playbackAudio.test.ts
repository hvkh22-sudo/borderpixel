/**
 * The camera leaves the iOS audio session in playAndRecord, where a take plays quietly through the
 * earpiece: screens that play a take switch the session back to normal playback.
 */
import { setAudioModeAsync } from 'expo-audio';
import { Platform } from 'react-native';

import { logDiagnostic } from '../diagnosticsLog';
import { holdRecordingAudio, preparePlaybackAudio } from '../playbackAudio';

jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('../diagnosticsLog', () => ({ logDiagnostic: jest.fn() }));

const setMode = jest.mocked(setAudioModeAsync);
const flush = () => new Promise((resolve) => setImmediate(resolve));
const os = Platform.OS;

beforeEach(() => {
  Platform.OS = 'ios';
  setMode.mockClear();
  jest.mocked(logDiagnostic).mockClear();
});
afterAll(() => {
  Platform.OS = os;
});

it('switches the iOS session to playback', () => {
  preparePlaybackAudio();
  expect(setMode).toHaveBeenCalledWith({ allowsRecording: false, playsInSilentMode: true });
});

it('leaves Android alone', () => {
  Platform.OS = 'android';
  preparePlaybackAudio();
  expect(setMode).not.toHaveBeenCalled();
});

it('logs a rejected or thrown failure and never throws', async () => {
  const rejected = new Error('rejected');
  setMode.mockRejectedValueOnce(rejected);
  expect(() => preparePlaybackAudio()).not.toThrow();
  await flush();
  expect(logDiagnostic).toHaveBeenLastCalledWith('recording', 'playback_audio_failed', rejected);

  const thrown = new Error('thrown');
  setMode.mockImplementationOnce(() => {
    throw thrown;
  });
  expect(() => preparePlaybackAudio()).not.toThrow();
  await flush();
  expect(logDiagnostic).toHaveBeenLastCalledWith('recording', 'playback_audio_failed', thrown);
});

it('does nothing while the Record screen holds the session, until every hold is released', () => {
  const first = holdRecordingAudio();
  const second = holdRecordingAudio();
  preparePlaybackAudio();
  first();
  first();
  preparePlaybackAudio();
  expect(setMode).not.toHaveBeenCalled();
  second();
  preparePlaybackAudio();
  expect(setMode).toHaveBeenCalledTimes(1);
});
