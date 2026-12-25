/**
 * @jest-environment node
 */
/* Caption flow: generate (mocked recognizer) → script-aware correction → edit → save. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { createRepos, OK_BUTTON, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockTranscribe = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
// Burn-in on (TestFlight / diagnostics override) unless a test turns it off like the production build.
let mockBurnInOk = true;
// Captions supported unless a test turns speech recognition off (e.g. the iOS Simulator in CI).
let mockCaptionsOk = true;
// Supported whatever the platform facts say (a test that switches Platform.OS to Android).
let mockCaptionsForceOk = false;
jest.mock('../../services/deviceSupport', () => {
  const actual = jest.requireActual('../../services/deviceSupport');
  return {
    ...actual,
    support: {
      ...actual.support,
      burnIn: () => (mockBurnInOk ? { ok: true } : { ok: false, reason: 'flag_off' }),
      captions: () =>
        mockCaptionsForceOk ? { ok: true } : mockCaptionsOk ? actual.support.captions() : { ok: false, reason: 'no_recognizer' },
    },
  };
});
jest.mock('../../services/transcription', () => ({
  ...jest.requireActual('../../services/transcription'),
  transcribeRecording: (...a: unknown[]) => mockTranscribe(...a),
}));
jest.mock('../../services/files', () => ({ recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }) }));
// Whether a take saved without sound kept audio that Restore sound can merge.
let mockCanRestore = false;
jest.mock('../../features/recording/finalizeTake', () => ({
  ...jest.requireActual('../../features/recording/finalizeTake'),
  canRestoreAudio: () => mockCanRestore,
}));
// One player per screen, like useVideoPlayer, so a test can see what the screen did to it.
const mockPlayer = { currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() };
jest.mock('expo-video', () => ({
  useVideoPlayer: () => mockPlayer,
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, _e: string, initial: unknown) => initial,
}));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
  // Focus effects run on mount; their cleanups are kept so a test can blur the screen (open another).
  useFocusEffect: (cb: () => void | (() => void)) => {
    const React = require('react');
    React.useEffect(() => {
      const cleanup = cb();
      if (cleanup) mockBlurs.push(cleanup);
      return cleanup;
    }, [cb]);
  },
}));
/** The cleanups of the screen's focus effects: calling them is what navigating away does. */
const mockBlurs: (() => void)[] = [];
// Generation can run for minutes: the screen stays awake only while it runs.
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));
const keepAwake = () => jest.mocked(require('expo-keep-awake') as typeof import('expo-keep-awake'));

// The screen is open: the jest preset leaves AppState.currentState a mock function, not a state.
const presetAppState: unknown = require('react-native').AppState.currentState;
afterAll(() => {
  require('react-native').AppState.currentState = presetAppState;
});

// Load (and, on a cold Jest cache, transform) the screen's module tree once, outside any test: on
// a CI runner without a transform cache that took ~4-5 s and pushed the first test past its 5 s
// limit (js job 157111621433). Each test keeps its own 5 s budget for the work it checks.
beforeAll(() => {
  require('../captions/[id]');
}, 60_000);

beforeEach(async () => {
  require('react-native').AppState.currentState = 'active';
  mockRepos = await createRepos();
  mockPush.mockClear();
  mockTranscribe.mockReset();
  mockPlayer.currentTime = 0;
  mockPlayer.play.mockClear();
  mockPlayer.pause.mockReset();
  mockBlurs.length = 0;
  keepAwake().activateKeepAwakeAsync.mockClear();
  keepAwake().deactivateKeepAwake.mockClear();
  mockBurnInOk = true;
  mockCaptionsOk = true;
  mockCaptionsForceOk = false;
  mockCanRestore = false;
  useAccess.setState({ access: FREE_ACCESS });
  useSettings.setState({ captionWordHighlight: false });
});

const timedResult = {
  transcript: 'write your script',
  segments: ['write', 'your', 'script'].map((w, i) => ({ text: w, startMs: i * 400, endMs: i * 400 + 350, confidence: 0.9 })),
};

async function setupTake() {
  const s = await mockRepos.scripts.create({ title: 'T', body: 'Write your script before you hit record.' });
  const r = await mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  mockParams.id = r.id;
  return r;
}

describe('Captions editor', () => {
  it('switches the audio session to playback when the screen opens', async () => {
    const setMode = jest.spyOn(require('expo-audio') as typeof import('expo-audio'), 'setAudioModeAsync');
    await setupTake();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await waitFor(() => expect(setMode).toHaveBeenCalledWith({ allowsRecording: false, playsInSilentMode: true }));
    setMode.mockRestore();
  });

  it('generates captions with script spelling and saves them', async () => {
    const r = await setupTake();
    mockTranscribe.mockResolvedValue({
      transcript: 'write your scrip before you hit record',
      segments: ['write', 'your', 'scrip', 'before', 'you', 'hit', 'record'].map((w, i) => ({
        text: w,
        startMs: i * 400,
        endMs: i * 400 + 350,
        confidence: 0.9,
      })),
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    // "scrip" corrected to the script's "script"; segmentation splits into short cues.
    expect(await screen.findByDisplayValue('Write your script before you')).toBeTruthy();
    expect(screen.getByDisplayValue('hit record.')).toBeTruthy();

    await fireEvent.changeText(screen.getByDisplayValue('hit record.'), 'hit Record!');
    // Leaving before saving would lose minutes of on-device work: the screen asks first.
    const preventRemove = jest.mocked(require('expo-router/react-navigation').usePreventRemove);
    expect(preventRemove.mock.calls.at(-1)?.[0]).toBe(true);
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => c.text)).toEqual(['Write your script before you', 'hit Record!']));
    expect(preventRemove.mock.calls.at(-1)?.[0]).toBe(false);
  });

  it('saves generated captions when the app goes to the background (the OS may close it there)', async () => {
    const { AppState } = require('react-native');
    const listeners: ((s: string) => void)[] = [];
    const original = AppState.addEventListener;
    AppState.addEventListener = (e: string, h: (s: string) => void) => {
      if (e === 'change') listeners.push(h);
      return { remove: () => {} };
    };
    const r = await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByLabelText('Save captions');
    expect((await mockRepos.recordings.get(r.id))?.cues).toBeFalsy();
    await act(async () => {
      listeners.forEach((l) => l('background'));
    });
    try {
      await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.length).toBeGreaterThan(0));
    } finally {
      AppState.addEventListener = original;
    }
  });

  it('keeps the edits and says so when saving fails (e.g. a full disk)', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByLabelText('Save captions');
    jest.spyOn(mockRepos.recordings, 'saveCaptions').mockRejectedValueOnce(new Error('SQLITE_FULL'));
    const router = require('expo-router').router;
    router.back.mockClear();
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Your captions couldn’t be saved. Free up some storage and try again.', undefined, OK_BUTTON));
    expect(router.back).not.toHaveBeenCalled();
    const preventRemove = jest.mocked(require('expo-router/react-navigation').usePreventRemove);
    expect(preventRemove.mock.calls.at(-1)?.[0]).toBe(true);
    expect((await mockRepos.recordings.get(r.id))?.cues).toBeFalsy();
    alert.mockRestore();
  });

  it('saves once and goes back once for a double tap on Save (not one screen too far)', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    const saveButton = await screen.findByLabelText('Save captions');
    let finish!: () => void;
    const real = mockRepos.recordings.saveCaptions.bind(mockRepos.recordings);
    const saveCaptions = jest
      .spyOn(mockRepos.recordings, 'saveCaptions')
      .mockImplementation((...a: Parameters<typeof real>) => new Promise<void>((r) => (finish = r)).then(() => real(...a)));
    const router = require('expo-router').router;
    router.back.mockClear();
    await act(async () => {
      fireEvent.press(saveButton);
      fireEvent.press(saveButton);
    });
    await waitFor(() => expect(saveCaptions).toHaveBeenCalled());
    await act(async () => finish());
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(saveCaptions).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
    saveCaptions.mockRestore();
  });

  it('lets Save be tapped again after a failed save, and then goes back', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByLabelText('Save captions');
    const saveCaptions = jest.spyOn(mockRepos.recordings, 'saveCaptions').mockRejectedValueOnce(new Error('SQLITE_FULL'));
    const router = require('expo-router').router;
    router.back.mockClear();
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Your captions couldn’t be saved. Free up some storage and try again.', undefined, OK_BUTTON));
    expect(router.back).not.toHaveBeenCalled();
    // Past the double-tap hold, the next tap saves for real.
    const { SINGLE_FLIGHT_HOLD_MS } = require('../../hooks/useSingleFlight');
    await act(() => new Promise((done) => setTimeout(done, SINGLE_FLIGHT_HOLD_MS + 50)));
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(saveCaptions).toHaveBeenCalledTimes(2);
    expect((await mockRepos.recordings.get(r.id))?.cues?.length).toBeGreaterThan(0);
    saveCaptions.mockRestore();
    alert.mockRestore();
  });

  it('offers Open Settings when speech recognition was denied for good', async () => {
    await setupTake();
    const speech = jest.requireMock('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const getPerm = speech.getPermissionsAsync;
    speech.getPermissionsAsync = () => Promise.resolve({ granted: false, canAskAgain: false });
    // A truly blocked permission: the request answers denied without showing a prompt.
    speech.requestPermissionsAsync = jest.fn(() => Promise.resolve({ granted: false, canAskAgain: false }));
    const { Linking } = require('react-native');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    try {
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      await fireEvent.press(await screen.findByTestId('captions-open-settings'));
      expect(openSettings).toHaveBeenCalled();
      expect(mockTranscribe).not.toHaveBeenCalled();
    } finally {
      speech.getPermissionsAsync = getPerm;
      delete speech.requestPermissionsAsync;
    }
  });

  // The combined permission is only RECORD_AUDIO on Android ("Microphone" in Settings); on iOS it
  // is denied when either the microphone or Speech Recognition is off. The copy names what to allow.
  it.each([
    ['android', 'To create captions, allow the microphone in Settings.'],
    ['ios', 'To create captions, allow the microphone and speech recognition in Settings.'],
  ] as const)('names the permissions to allow on %s when denied', async (os, copy) => {
    await setupTake();
    const { Platform } = require('react-native');
    jest.replaceProperty(Platform, 'OS', os);
    mockCaptionsForceOk = true;
    const speech = jest.requireMock('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const getPerm = speech.getPermissionsAsync;
    speech.getPermissionsAsync = () => Promise.resolve({ granted: false, canAskAgain: false });
    // A truly blocked permission: the request answers denied without showing a prompt.
    speech.requestPermissionsAsync = jest.fn(() => Promise.resolve({ granted: false, canAskAgain: false }));
    try {
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      expect((await screen.findByTestId('captions-error')).props.children).toBe(copy);
      expect(screen.getByTestId('captions-open-settings')).toBeTruthy();
    } finally {
      speech.getPermissionsAsync = getPerm;
      delete speech.requestPermissionsAsync;
      jest.restoreAllMocks();
    }
  });

  it('says the take no longer exists for an unknown id', async () => {
    mockParams.id = 'gone';
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect(await screen.findByText('This take no longer exists.')).toBeTruthy();
    expect(screen.queryByLabelText('Generate captions')).toBeNull();
  });

  // ios-e2e on d4866e6 (job 152255449513): a stale captions link on a simulator without speech
  // recognition showed "not available on this device" instead of saying the take is gone.
  it('says the take no longer exists even where captions are not supported', async () => {
    mockCaptionsOk = false;
    mockParams.id = 'gone';
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect(await screen.findByText('This take no longer exists.')).toBeTruthy();
    expect(screen.queryByTestId('captions-unsupported')).toBeNull();
  });

  it('still says captions are not supported for a take that exists', async () => {
    mockCaptionsOk = false;
    await setupTake();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect(await screen.findByTestId('captions-unsupported')).toBeTruthy();
    expect(screen.queryByText('This take no longer exists.')).toBeNull();
  });

  it('tells the user when no speech was heard and never invents text', async () => {
    await setupTake();
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValue(new TranscriptionError('no_speech'));
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByText('We didn’t hear any speech in this take.')).toBeTruthy();
    expect(screen.queryByLabelText('Save captions')).toBeNull();
  });

  it('says a take has no sound to caption, without a Retry that can never work', async () => {
    await setupTake();
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValue(new TranscriptionError('no_audio'));
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect((await screen.findByTestId('captions-error')).props.children).toBe('This take has no sound to caption.');
    expect(screen.queryByTestId('captions-generate')).toBeNull();
  });

  // The language has no on-device recognizer: Retry with the same language fails the same way, so the
  // screen names the way out and opens Settings, and Generate works again with another language.
  it('points to Speech language instead of a Retry when the language has no on-device captions', async () => {
    await setupTake();
    const before = useSettings.getState().speechLocale;
    useSettings.setState({ speechLocale: 'en-US' });
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValueOnce(new TranscriptionError('language_not_supported'));
    try {
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      expect((await screen.findByTestId('captions-error')).props.children).toBe(
        'This device can’t create captions in this speech language. Choose another in Settings > Speech language.',
      );
      expect(screen.queryByTestId('captions-generate')).toBeNull();
      await fireEvent.press(screen.getByTestId('captions-speech-language'));
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/settings'));
      // Back with another speech language: Generate is offered again and uses it.
      mockTranscribe.mockResolvedValue(timedResult);
      await act(async () => useSettings.setState({ speechLocale: 'es-ES' }));
      expect(screen.queryByTestId('captions-error')).toBeNull();
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      await screen.findByLabelText('Save captions');
      expect(mockTranscribe.mock.calls.at(-1)?.[1]).toBe('es-ES');
    } finally {
      useSettings.setState({ speechLocale: before });
    }
  });

  // iOS "service-not-allowed" (Siri/Dictation off or restricted by Screen Time, on-device assets
  // missing): Retry fails the same way until it is fixed in Settings, so none is offered; coming back
  // to the app offers Generate again.
  it('says to turn on Dictation instead of a Retry when speech recognition is not allowed (iOS)', async () => {
    await setupTake();
    const appState = captureAppState();
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValueOnce(new TranscriptionError('service_not_allowed'));
    try {
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      expect((await screen.findByTestId('captions-error')).props.children).toBe(
        'Speech recognition isn’t available on this device. Turn on Dictation in Settings and make sure Screen Time doesn’t restrict it, then try again.',
      );
      expect(screen.queryByTestId('captions-generate')).toBeNull();
      // Back from Settings: the error no longer stands in the way of another try.
      await appState.background();
      await appState.active();
      expect(screen.queryByTestId('captions-error')).toBeNull();
      mockTranscribe.mockResolvedValue(timedResult);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      await screen.findByLabelText('Save captions');
    } finally {
      appState.restore();
    }
  });

  // Android without an on-device recognizer (or without promptly-media): transcription refuses up
  // front, and transcribing again fails the same way, so no Retry is offered.
  it('says captions are not available on this device without a Retry that can never work', async () => {
    await setupTake();
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValue(new TranscriptionError('unsupported_device'));
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect((await screen.findByTestId('captions-error')).props.children).toBe('Automatic captions aren’t available on this device yet.');
    expect(screen.queryByTestId('captions-generate')).toBeNull();
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
  });

  // A file audioSource on Android 13+ works with the on-device recognizer only: where the phone has
  // none, Captions are not offered at all instead of failing every part with Retry.
  it('is not offered on Android without an on-device recognizer, and says why', async () => {
    await setupTake();
    const { Platform } = require('react-native');
    const { PromptlyMedia } = require('../../services/nativeMedia');
    const { deviceFacts } = require('../../services/deviceSupport');
    const speech = jest.requireMock('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const os = Platform.OS;
    jest.spyOn(PromptlyMedia, 'isAvailable').mockReturnValue(true);
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
    speech.supportsOnDeviceRecognition.mockReturnValue(false);
    try {
      // Device facts are kept per platform: read them on iOS first so Android's are probed afresh.
      Platform.OS = 'ios';
      deviceFacts();
      Platform.OS = 'android';
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      expect(await screen.findByTestId('captions-unsupported')).toBeTruthy();
      expect(screen.getByText('Captions need on-device speech recognition, which this device doesn’t offer.')).toBeTruthy();
      expect(screen.queryByLabelText('Generate captions')).toBeNull();
    } finally {
      Platform.OS = os;
      speech.supportsOnDeviceRecognition.mockReturnValue(true);
      deviceFacts();
      jest.restoreAllMocks();
    }
  });

  // Settings opens over the editor: the take must not keep playing, with sound, underneath it.
  it('pauses the take when another screen opens over the editor', async () => {
    await setupTake();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByLabelText('Generate captions');
    expect(mockPlayer.pause).not.toHaveBeenCalled();
    await act(async () => mockBlurs.forEach((blur) => blur()));
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it('leaving after the player was released does not throw', async () => {
    await setupTake();
    mockPlayer.pause.mockImplementation(() => {
      throw new Error('Cannot use shared object that was already released');
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByLabelText('Generate captions');
    await act(async () => expect(() => mockBlurs.forEach((blur) => blur())).not.toThrow());
  });

  it('opens Settings once on a double tap of Speech language', async () => {
    await setupTake();
    const before = useSettings.getState().speechLocale;
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValueOnce(new TranscriptionError('language_not_supported'));
    try {
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      const button = await screen.findByTestId('captions-speech-language');
      await fireEvent.press(button);
      await fireEvent.press(button);
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/settings'));
      await act(async () => {});
      expect(mockPush).toHaveBeenCalledTimes(1);
      // Paused before Settings covers it, not only once the blur arrives.
      expect(mockPlayer.pause).toHaveBeenCalled();
    } finally {
      useSettings.setState({ speechLocale: before });
    }
  });

  it('says a take saved without sound has nothing to caption, without starting transcription', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello' });
    const r = await mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = r.id;
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect((await screen.findByTestId('captions-error')).props.children).toBe('This take has no sound to caption.');
    expect(screen.queryByTestId('captions-generate')).toBeNull();
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it('points to Restore sound when a take saved without sound kept its audio', async () => {
    mockCanRestore = true;
    const r = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = r.id;
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect((await screen.findByTestId('captions-error')).props.children).toBe(
      'This take has no sound to caption. Restore its sound on the take screen first.',
    );
    expect(screen.queryByTestId('captions-generate')).toBeNull();
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  // F7: only Voice Follow locks. Every caption style is free, with no PRO badge and no paywall.
  it('lets free users pick any caption style, with no PRO badge or paywall', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue({ transcript: 'hello', segments: [{ text: 'hello', startMs: 0, endMs: 500, confidence: 0.9 }] });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(screen.queryByLabelText('Creator Bold, PRO')).toBeNull();
    expect(screen.queryByText('PRO')).toBeNull();
    await fireEvent.press(await screen.findByLabelText('Creator Bold'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText('HELLO', { includeHiddenElements: true })).toBeTruthy();
  });

  it('highlights the spoken word for Pro users with word-timed captions', async () => {
    await setupTake();
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    const toggle = await screen.findByLabelText('Word highlighting');
    // Clean has no highlight colour: the row explains which styles show it.
    // Toggle rows expose their subtitle as the switch's hint (the visible text is hidden from AT).
    expect(screen.getByLabelText('Word highlighting').props.accessibilityHint).toBe('Choose Soft Box, Creator Bold or Pop to see the highlight.');
    await fireEvent.press(screen.getByLabelText('Pop'));
    await fireEvent(toggle, 'valueChange', true);
    expect(useSettings.getState().captionWordHighlight).toBe(true);
    // Playback is at 0 ms: the first word is lit. (The overlay is visual only, hidden from AT.)
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId('caption-active-word', hidden)).toHaveTextContent('Write', { exact: false });

    // Editing the cue drops its word timing, so nothing is highlighted any more.
    await fireEvent.changeText(screen.getByDisplayValue('Write your script'), 'Write your scripts');
    expect(screen.queryByTestId('caption-active-word', hidden)).toBeNull();
    expect(screen.queryByLabelText('Word highlighting')).toBeNull();
  });

  it('lets free users turn on word highlighting, with no Pro label or paywall', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await fireEvent.press(await screen.findByLabelText('Soft Box'));
    expect(screen.getByLabelText('Word highlighting').props.accessibilityHint).not.toBe('Pro');
    await fireEvent(screen.getByLabelText('Word highlighting'), 'valueChange', true);
    expect(mockPush).not.toHaveBeenCalled();
    expect(useSettings.getState().captionWordHighlight).toBe(true);
    expect(screen.getByTestId('caption-active-word', { includeHiddenElements: true })).toHaveTextContent('Write', { exact: false });
  });

  it('does not offer word highlight on estimated timing', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue({ transcript: 'write your script', segments: [{ text: 'write your script', startMs: 0, endMs: 1200, confidence: 0.9 }] });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByText('Timing is approximate on this device. Word highlighting is unavailable.')).toBeTruthy();
    expect(screen.queryByLabelText('Word highlighting')).toBeNull();
  });

  // Bug hunt: the note pointed to "highlighted" captions, but no caption is ever marked for low confidence.
  it('asks for a review of hard-to-hear captions without promising highlighted ones', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue({
      transcript: 'write your script',
      segments: ['write', 'your', 'script'].map((w, i) => ({ text: w, startMs: i * 400, endMs: i * 400 + 350, confidence: 0.3 })),
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByText('Some words were hard to hear. Please review the captions before exporting.')).toBeTruthy();
    expect(screen.queryByText(/highlighted/)).toBeNull();
  });

  it('shows no hard-to-hear note when the words were heard clearly', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByDisplayValue('Write your script')).toBeTruthy();
    expect(screen.queryByText(/hard to hear/)).toBeNull();
  });

  // Launch build review 2026-12-13: without burn-in, style and word highlight reach no exported file.
  describe('without burn-in (production build)', () => {
    beforeEach(() => {
      mockBurnInOk = false;
    });

    it('hides the style picker, so nothing is sold as Pro that only changes the preview', async () => {
      await setupTake();
      mockTranscribe.mockResolvedValue(timedResult);
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      await screen.findByDisplayValue('Write your script');
      expect(screen.queryByLabelText('Creator Bold, PRO')).toBeNull();
      expect(screen.queryByLabelText('Soft Box')).toBeNull();
      expect(screen.queryByText('PRO')).toBeNull();
      expect(mockPush).not.toHaveBeenCalled();
    });

    it('hides word highlighting and its hints', async () => {
      await setupTake();
      useSettings.setState({ captionWordHighlight: true });
      useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
      mockTranscribe.mockResolvedValue(timedResult);
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      await screen.findByDisplayValue('Write your script');
      expect(screen.queryByLabelText('Word highlighting')).toBeNull();
      expect(screen.queryByText('Choose Soft Box, Creator Bold or Pop to see the highlight.')).toBeNull();
      expect(screen.queryByTestId('caption-active-word', { includeHiddenElements: true })).toBeNull();
    });

    it('previews a Pro style saved earlier as the neutral style, and keeps it stored on save', async () => {
      const r = await setupTake();
      await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 4000, text: 'Hello there' }] as never, 'bold');
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await screen.findByDisplayValue('Hello there');
      expect(screen.getByText('Hello there', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByText('HELLO THERE', { includeHiddenElements: true })).toBeNull();
      await fireEvent.changeText(screen.getByDisplayValue('Hello there'), 'Hello again');
      await fireEvent.press(screen.getByLabelText('Save captions'));
      expect((await mockRepos.recordings.get(r.id))?.captionStyle).toBe('bold');
    });

    it('does not mention word highlighting in the estimated-timing note', async () => {
      await setupTake();
      mockTranscribe.mockResolvedValue({ transcript: 'write your script', segments: [{ text: 'write your script', startMs: 0, endMs: 1200, confidence: 0.9 }] });
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      expect(await screen.findByText('Timing is approximate on this device.')).toBeTruthy();
      expect(screen.queryByText(/Word highlighting/)).toBeNull();
    });
  });

  it('shows part progress on long takes and can be cancelled', async () => {
    await setupTake();
    mockTranscribe.mockImplementation((_uri: string, _locale: string, opts: { signal: AbortSignal; onProgress: (n: number, t: number) => void }) => {
      opts.onProgress(2, 6);
      const { TranscriptionError } = jest.requireActual('../../services/transcription');
      return new Promise((_resolve, reject) => opts.signal.addEventListener('abort', () => reject(new TranscriptionError('cancelled'))));
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByText('Part 2 of 6')).toBeTruthy();
    expect(mockTranscribe.mock.calls[0]![2]).toMatchObject({ durationMs: 4000 });
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByText('Caption generation was cancelled.')).toBeTruthy();
  });

  it('starts one transcription for a double tap and does not log a cancel as a failure', async () => {
    await setupTake();
    mockTranscribe.mockImplementation((_uri: string, _locale: string, opts: { signal: AbortSignal }) => {
      const { TranscriptionError } = jest.requireActual('../../services/transcription');
      return new Promise((_resolve, reject) => opts.signal.addEventListener('abort', () => reject(new TranscriptionError('cancelled'))));
    });
    const { diagnosticsLog } = require('../../services/diagnosticsLog');
    const before = diagnosticsLog.entries().length;
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    const button = await screen.findByLabelText('Generate captions');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByText('Caption generation was cancelled.')).toBeTruthy();
    expect(diagnosticsLog.entries().length).toBe(before);
  });

  it('reports parts of the take that have no captions', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue({
      ...timedResult,
      gaps: [
        { startMs: 49_000, endMs: 99_000, reason: 'failed' },
        { startMs: 120_000, endMs: 300_000, reason: 'stopped_early' },
      ],
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByText('Part of the take couldn’t be transcribed (0:49–1:39). Captions are missing there.')).toBeTruthy();
    expect(screen.getByText(/^Captions stop at 2:00\./)).toBeTruthy();
  });

  it('shows the captions heard before an iOS recognizer error, with the rest of the take as a gap (not the error)', async () => {
    await setupTake(); // 4 s take
    const { Platform } = require('react-native');
    jest.replaceProperty(Platform, 'OS', 'ios');
    // iOS recognizes a WAV made from the take's sound.
    const { PromptlyMedia } = require('../../services/nativeMedia') as typeof import('../../services/nativeMedia');
    jest.spyOn(PromptlyMedia, 'isAvailable').mockReturnValue(true);
    jest.spyOn(PromptlyMedia, 'extractAudioToWav').mockResolvedValue({ uri: 'file:///cache/exports/audio_1.wav', sampleRate: 16_000, durationMs: 4_000 });
    // The real iOS transcription path, driven through the speech recognition module.
    const speech = (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
    const listeners: Record<string, ((e: unknown) => void)[]> = {};
    const emit = (name: string, e: unknown = {}) => (listeners[name] ?? []).slice().forEach((cb) => cb(e));
    jest.spyOn(speech, 'addListener').mockImplementation(((name: string, cb: (e: unknown) => void) => {
      (listeners[name] ??= []).push(cb);
      return { remove: () => listeners[name]!.splice(listeners[name]!.indexOf(cb), 1) };
    }) as unknown as typeof speech.addListener);
    const word = (w: string, start: number) => ({ segment: w, startTimeMillis: start, endTimeMillis: start + 350, confidence: 0.9 });
    (speech as unknown as { start: () => void }).start = () =>
      setTimeout(() => {
        emit('result', { isFinal: true, results: [{ transcript: 'write your', segments: [word('write', 0), word('your', 400)] }] });
        emit('result', { isFinal: true, results: [{ transcript: 'script', segments: [word('script', 800)] }] });
        emit('error', { error: 'network', message: 'connection to the speech process was lost' });
        emit('end');
      }, 0);
    mockTranscribe.mockImplementation(jest.requireActual('../../services/transcription').transcribeRecording);
    try {
      const Captions = require('../captions/[id]').default;
      await renderScreen(<Captions />);
      await fireEvent.press(await screen.findByLabelText('Generate captions'));
      expect(await screen.findByText('Part of the take couldn’t be transcribed (0:01–0:04). Captions are missing there.')).toBeTruthy();
      expect(screen.getAllByDisplayValue(/script/).length).toBeGreaterThan(0);
      expect(screen.queryByText('Captions couldn’t be created. Please try again.')).toBeNull();
    } finally {
      delete (speech as unknown as { start?: () => void }).start;
    }
  });
});

describe('Captions editor: keeps the screen awake while generating', () => {
  /** A transcription that settles only when the test says so (and ignores Cancel unless told). */
  function deferredTranscription() {
    let settle!: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
    mockTranscribe.mockImplementation(() => new Promise((resolve, reject) => (settle = { resolve, reject })));
    return () => settle;
  }
  const activeTag = () => keepAwake().activateKeepAwakeAsync.mock.calls[0]?.[0];

  it('is not kept awake before Generate', async () => {
    await setupTake();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByLabelText('Generate captions');
    expect(keepAwake().activateKeepAwakeAsync).not.toHaveBeenCalled();
  });

  it('stays awake from Generate until the captions are ready, then lets the screen lock again', async () => {
    await setupTake();
    const settle = deferredTranscription();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalled());
    expect(keepAwake().activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
    const tag = activeTag();
    // A tag of its own, so the recorder's keep-awake (the default tag) is never released by this screen.
    expect(typeof tag).toBe('string');
    expect(tag).not.toBe('ExpoKeepAwakeDefaultTag');
    expect(keepAwake().deactivateKeepAwake).not.toHaveBeenCalled();
    await act(async () => settle().resolve(timedResult));
    await screen.findByLabelText('Save captions');
    expect(keepAwake().deactivateKeepAwake).toHaveBeenCalledWith(tag);
  });

  it('lets the screen lock again when generation fails', async () => {
    await setupTake();
    const settle = deferredTranscription();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalled());
    await act(async () => settle().reject(new Error('recognizer crashed')));
    await screen.findByLabelText('Try again');
    expect(keepAwake().deactivateKeepAwake).toHaveBeenCalledWith(activeTag());
  });

  it('lets the screen lock again when generation is cancelled', async () => {
    await setupTake();
    mockTranscribe.mockImplementation((_uri: string, _locale: string, opts: { signal: AbortSignal }) => {
      const { TranscriptionError } = jest.requireActual('../../services/transcription');
      return new Promise((_resolve, reject) => opts.signal.addEventListener('abort', () => reject(new TranscriptionError('cancelled'))));
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await waitFor(() => expect(keepAwake().activateKeepAwakeAsync).toHaveBeenCalled());
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByText('Caption generation was cancelled.')).toBeTruthy();
    expect(keepAwake().deactivateKeepAwake).toHaveBeenCalledWith(activeTag());
  });

  it('lets the screen lock again when the editor closes mid-run, even before the run settles', async () => {
    await setupTake();
    deferredTranscription(); // never settles, not even on Cancel
    const Captions = require('../captions/[id]').default;
    const view = await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await waitFor(() => expect(keepAwake().activateKeepAwakeAsync).toHaveBeenCalled());
    expect(keepAwake().deactivateKeepAwake).not.toHaveBeenCalled();
    await view.unmount();
    expect(keepAwake().deactivateKeepAwake).toHaveBeenCalledWith(activeTag());
  });

  it('keeps generating when the screen cannot be kept awake', async () => {
    await setupTake();
    keepAwake().activateKeepAwakeAsync.mockRejectedValueOnce(new Error('no current activity'));
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    expect(await screen.findByLabelText('Save captions')).toBeTruthy();
  });
});

describe('Captions editor: long cues (B79)', () => {
  const LONG = 'This is a very long caption that an older build allowed and that would grow past the edge of the video frame';

  it('previews and saves a cue from an older build split into parts of at most two lines', async () => {
    const { wrapCueLines, MAX_CUE_LINES } = jest.requireActual('../../features/captions/captions');
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 6000, text: LONG }], 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    const hidden = { includeHiddenElements: true };
    // The overlay shows only the first part at 0 ms, as the exported video and SRT will.
    await screen.findByLabelText('Save captions');
    expect(screen.queryByText(LONG, hidden)).toBeNull();
    expect(screen.getByText(/^This is a very long caption/, hidden)).toBeTruthy();
    // The list is split on load too: no field holds more than its maxLength (Android cuts the rest).
    expect(screen.queryByDisplayValue(LONG)).toBeNull();
    const fields = screen.getAllByLabelText(/^Caption \d+, starts at/);
    expect(fields.length).toBeGreaterThan(1);
    for (const field of fields) expect(wrapCueLines(field.props.value).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.length).toBeGreaterThan(1));
    const saved = (await mockRepos.recordings.get(r.id))!.cues!;
    for (const c of saved) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    expect(saved.map((c) => c.text).join(' ')).toBe(LONG);
    expect(saved[0]!.startMs).toBe(0);
    expect(saved.at(-1)!.endMs).toBe(6000);
  });
});

describe('Captions editor: small UX fixes (B99)', () => {
  it('shows a loading state, not a Generate button that does nothing, until the take is read', async () => {
    await setupTake();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const get = mockRepos.recordings.get.bind(mockRepos.recordings);
    jest.spyOn(mockRepos.recordings, 'get').mockImplementation(async (id: string) => {
      await gate;
      return get(id);
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect(screen.queryByLabelText('Generate captions')).toBeNull();
    expect(await screen.findByTestId('captions-loading')).toBeTruthy();
    await act(async () => release());
    expect(await screen.findByLabelText('Generate captions')).toBeTruthy();
    expect(screen.queryByTestId('captions-loading')).toBeNull();
  });

  it('asks before Generate again throws away edits not yet saved', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    // Generated captions live only on screen until saved: replacing them asks first.
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await fireEvent.changeText(await screen.findByDisplayValue('Write your script'), 'my own words');
    await fireEvent.press(screen.getByLabelText('Generate again'));
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alert.mock.calls[0] as [string, string, { text: string; style?: string; onPress?: () => void }[]];
    expect(title).toBe('Generate the captions again?');
    expect(message).toBe('Your edits will be replaced by new captions.');
    // Cancel keeps the edits on screen.
    expect(buttons.find((b) => b.style === 'cancel')).toBeTruthy();
    expect(screen.getByDisplayValue('my own words')).toBeTruthy();
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
    expect(await screen.findByLabelText('Generate captions')).toBeTruthy();
    alert.mockRestore();
  });

  it('announces the ready captions once per Generate, not after each edit', async () => {
    const { AccessibilityInfo, Alert } = require('react-native');
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    said.mockClear();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const ready = () => said.mock.calls.map((c) => c[0] as string).filter((m) => m.includes('ready to edit'));
    await setupTake();
    mockTranscribe.mockResolvedValue({
      transcript: 'write your script before you hit record',
      segments: ['write', 'your', 'script', 'before', 'you', 'hit', 'record'].map((w, i) => ({ text: w, startMs: i * 400, endMs: i * 400 + 350, confidence: 0.9 })),
    });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByDisplayValue('hit record.');
    expect(ready()).toEqual(['2 captions ready to edit']);
    // Editing changes the count: nothing is announced again.
    await fireEvent.press(screen.getAllByLabelText('Delete caption')[1]!);
    await fireEvent.press(screen.getByLabelText('Undo'));
    await fireEvent.press(screen.getAllByLabelText('Delete caption')[1]!);
    expect(ready()).toEqual(['2 captions ready to edit']);
    // A second Generate with the same count is announced.
    await fireEvent.press(screen.getByLabelText('Generate again'));
    const buttons = alert.mock.calls.at(-1)![2] as { style?: string; onPress?: () => void }[];
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByDisplayValue('hit record.');
    expect(ready()).toEqual(['2 captions ready to edit', '2 captions ready to edit']);
    said.mockRestore();
    alert.mockRestore();
  });

  it('goes straight back to Generate when nothing is on screen to lose and nothing is stored', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    // Every caption deleted and that saved: nothing stored, nothing edited.
    await fireEvent.press(await screen.findByLabelText('Delete caption'));
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues).toEqual([]));
    await fireEvent.press(screen.getByLabelText('Generate again'));
    expect(alert).not.toHaveBeenCalled();
    expect(await screen.findByLabelText('Generate captions')).toBeTruthy();
    alert.mockRestore();
  });

  // Captions saved before blank cues were dropped on save can hold only blank cues: that is no
  // captions (as on the take and export screens), so the editor offers Generate, not blank fields.
  it('offers Generate for stored captions whose every text is blank (saved by an older build)', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await setupTake();
    const blank = [
      { id: 'c1', startMs: 0, endMs: 1000, text: '' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: ' \n ' },
    ];
    await mockRepos.recordings.saveCaptions(r.id, blank, 'bold', 'upper');
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect(await screen.findByLabelText('Generate captions')).toBeTruthy();
    expect(screen.queryByLabelText('Save captions')).toBeNull();
    expect(screen.queryAllByLabelText(/^Caption \d+, starts at/)).toHaveLength(0);
    // Opening the editor deletes nothing: the stored row stays as it was until a save replaces it.
    expect((await mockRepos.recordings.get(r.id))?.cues).toEqual(blank);
    // Nothing worth keeping is stored, so Generate does not ask before replacing it.
    await fireEvent.press(screen.getByLabelText('Generate captions'));
    expect(await screen.findByDisplayValue('Write your script')).toBeTruthy();
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

/** Captures AppState listeners so a test can send the app to the background. */
function captureAppState() {
  const { AppState } = require('react-native');
  const listeners: ((s: string) => void)[] = [];
  const original = AppState.addEventListener;
  AppState.addEventListener = (e: string, h: (s: string) => void) => {
    if (e === 'change') listeners.push(h);
    return { remove: () => {} };
  };
  return {
    background: () => act(async () => listeners.forEach((l) => l('background'))),
    /** The iOS app switcher: swiping the app away from there kills it with no 'background' event. */
    inactive: () => act(async () => listeners.forEach((l) => l('inactive'))),
    active: () => act(async () => listeners.forEach((l) => l('active'))),
    restore: () => (AppState.addEventListener = original),
  };
}

describe('Captions editor: Generate again over stored captions', () => {
  type Button = { text: string; style?: string; onPress?: () => void };
  const stored = [{ id: 'c1', startMs: 0, endMs: 1000, text: 'my hand-edited words' }];
  let appState: ReturnType<typeof captureAppState>;
  beforeEach(() => {
    appState = captureAppState();
  });
  afterEach(() => appState.restore());

  async function openStored() {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, stored, 'clean', 'lower');
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue('my hand-edited words');
    return r;
  }
  const storedTexts = async (id: string) => (await mockRepos.recordings.get(id))?.cues?.map((c) => c.text);

  it('does not let the background save replace stored captions with a regeneration nobody chose', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await openStored();
    // No edits on screen, but the stored captions are about to be replaced: the user is asked.
    await fireEvent.press(screen.getByLabelText('Generate again'));
    const call = alert.mock.calls[0] as [string, string, Button[]] | undefined;
    if (call) await act(async () => call[2].find((b) => b.style === 'cancel')!.onPress?.());
    // Without the question this would be the Generate step, and the new captions would follow.
    const generateButton = screen.queryByLabelText('Generate captions');
    if (generateButton) {
      await fireEvent.press(generateButton);
      await screen.findByLabelText('Save captions');
    }
    await appState.background();
    await act(async () => {});
    expect(await storedTexts(r.id)).toEqual(['my hand-edited words']);
    expect(call?.[0]).toBe('Generate the captions again?');
    expect(call?.[1]).toBe('Your saved captions and any edits will be replaced by new captions.');
    expect(screen.getByDisplayValue('my hand-edited words')).toBeTruthy();
    alert.mockRestore();
  });

  it('replaces stored captions once the user chose Generate again, and the background save keeps the new ones', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await openStored();
    await fireEvent.press(screen.getByLabelText('Generate again'));
    const [, , buttons] = alert.mock.calls[0] as [string, string, Button[]];
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByDisplayValue('Write your script');
    await appState.background();
    await waitFor(async () => expect(await storedTexts(r.id)).toEqual(['Write your script']));
    // Saved by the background save: a second Generate again asks again.
    await fireEvent.press(screen.getByLabelText('Generate again'));
    expect(alert).toHaveBeenCalledTimes(2);
    alert.mockRestore();
  });

  it('still saves hand edits to stored captions when the app goes to the background', async () => {
    const r = await openStored();
    await fireEvent.changeText(screen.getByDisplayValue('my hand-edited words'), 'edited again');
    await appState.background();
    await waitFor(async () => expect(await storedTexts(r.id)).toEqual(['edited again']));
  });

  it('saves hand edits when the app becomes inactive (the app switcher can kill it with no background event)', async () => {
    const r = await openStored();
    await fireEvent.changeText(screen.getByDisplayValue('my hand-edited words'), 'edited in the switcher');
    await appState.inactive();
    await waitFor(async () => expect(await storedTexts(r.id)).toEqual(['edited in the switcher']));
  });
});

describe('Captions editor: a Generate again that is cancelled or fails', () => {
  type Button = { text: string; style?: string; onPress?: () => void };
  let alert: jest.SpyInstance;
  beforeEach(() => {
    alert = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => alert.mockRestore());

  const preventRemove = () => jest.mocked(require('expo-router/react-navigation').usePreventRemove);
  /** Generate again, confirmed when the screen asks, then Generate on the Generate step. */
  async function generateAgain() {
    alert.mockClear();
    await fireEvent.press(screen.getByLabelText('Generate again'));
    const call = alert.mock.calls.at(-1) as [string, string, Button[]] | undefined;
    if (call) await act(async () => call[2].find((b) => b.style === 'destructive')!.onPress!());
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
  }
  /** A run that waits for Cancel and then rejects as cancelled. */
  function cancellableRun() {
    mockTranscribe.mockImplementation((_uri: string, _locale: string, opts: { signal: AbortSignal }) => {
      const { TranscriptionError } = jest.requireActual('../../services/transcription');
      return new Promise((_resolve, reject) => opts.signal.addEventListener('abort', () => reject(new TranscriptionError('cancelled'))));
    });
  }

  it('brings the saved captions back after Cancel, still saved, with the cancel as a note', async () => {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'my hand-edited words' }], 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue('my hand-edited words');
    expect(preventRemove().mock.calls.at(-1)?.[0]).toBe(false);
    cancellableRun();
    await generateAgain();
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByDisplayValue('my hand-edited words')).toBeTruthy();
    expect(screen.getByText('Caption generation was cancelled.')).toBeTruthy();
    expect(screen.queryByTestId('captions-error')).toBeNull();
    expect(screen.getByLabelText('Save captions')).toBeTruthy();
    // Nothing changed since the save: leaving does not ask, and the stored captions are as they were.
    expect(preventRemove().mock.calls.at(-1)?.[0]).toBe(false);
    expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => c.text)).toEqual(['my hand-edited words']);
  });

  it('brings unsaved edits back after a failed run, still unsaved and undoable', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await fireEvent.changeText(await screen.findByDisplayValue('Write your script'), 'my own words');
    mockTranscribe.mockRejectedValue(new Error('recognizer crashed'));
    await generateAgain();
    expect(alert.mock.calls.at(-1)?.[1]).toBe('Your edits will be replaced by new captions.');
    expect(await screen.findByDisplayValue('my own words')).toBeTruthy();
    expect(screen.getByText('Captions couldn’t be created. Please try again.')).toBeTruthy();
    expect(screen.queryByLabelText('Try again')).toBeNull();
    expect(preventRemove().mock.calls.at(-1)?.[0]).toBe(true);
    await fireEvent.press(screen.getByLabelText('Undo'));
    expect(screen.getByDisplayValue('Write your script')).toBeTruthy();
  });

  it('does not apply a result that arrives after Cancel', async () => {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'my hand-edited words' }], 'clean', 'lower');
    // A recognizer that finishes anyway once cancelled.
    mockTranscribe.mockImplementation(
      (_uri: string, _locale: string, opts: { signal: AbortSignal }) =>
        new Promise((resolve) => opts.signal.addEventListener('abort', () => resolve(timedResult))),
    );
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue('my hand-edited words');
    await generateAgain();
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByDisplayValue('my hand-edited words')).toBeTruthy();
    expect(screen.queryByDisplayValue('Write your script')).toBeNull();
    expect(screen.getByText('Caption generation was cancelled.')).toBeTruthy();
    expect(preventRemove().mock.calls.at(-1)?.[0]).toBe(false);
  });

  async function openStored() {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'my hand-edited words' }], 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue('my hand-edited words');
    return r;
  }

  it('offers Open Settings on the note when Generate again is denied the permission', async () => {
    await openStored();
    const speech = jest.requireMock('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const getPerm = speech.getPermissionsAsync;
    speech.getPermissionsAsync = () => Promise.resolve({ granted: false, canAskAgain: false });
    speech.requestPermissionsAsync = jest.fn(() => Promise.resolve({ granted: false, canAskAgain: false }));
    const openSettings = jest.spyOn(require('react-native').Linking, 'openSettings').mockResolvedValue(undefined);
    try {
      await generateAgain();
      expect(await screen.findByDisplayValue('my hand-edited words')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('captions-open-settings'));
      expect(openSettings).toHaveBeenCalled();
    } finally {
      speech.getPermissionsAsync = getPerm;
      delete speech.requestPermissionsAsync;
      openSettings.mockRestore();
    }
  });

  it('offers Speech language on the note when Generate again cannot use the language', async () => {
    await openStored();
    const { TranscriptionError } = jest.requireActual('../../services/transcription');
    mockTranscribe.mockRejectedValue(new TranscriptionError('language_not_supported'));
    await generateAgain();
    expect(await screen.findByDisplayValue('my hand-edited words')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('captions-speech-language'));
    expect(mockPush).toHaveBeenCalledWith('/settings');
    // Back with another speech language: the note no longer applies, as on the first-run screen.
    const locale = useSettings.getState().speechLocale;
    try {
      await act(async () => useSettings.setState({ speechLocale: 'fr-FR' }));
      expect(screen.queryByTestId('captions-run-note')).toBeNull();
      expect(screen.queryByTestId('captions-speech-language')).toBeNull();
    } finally {
      await act(async () => useSettings.setState({ speechLocale: locale }));
    }
  });

  const CANCEL_NOTE = 'Caption generation was cancelled.';
  it.each([
    ['edits a caption', async (): Promise<unknown> => fireEvent.changeText(screen.getByDisplayValue('Write your script'), 'my own words')],
    ['shifts the timing', async (): Promise<unknown> => fireEvent.press(screen.getByLabelText(/later/i))],
    ['deletes a caption', async (): Promise<unknown> => fireEvent.press(screen.getByLabelText('Delete caption'))],
    ['saves', async (): Promise<unknown> => fireEvent.press(screen.getByLabelText('Save captions'))],
  ] as const)('removes the cancel note, and only it, once the user %s', async (_what, action) => {
    await setupTake();
    // No word timing: the captions carry the estimated-timing note.
    mockTranscribe.mockResolvedValue({ transcript: 'write your script', segments: [{ text: 'write your script', startMs: 0, endMs: 1200, confidence: 0.9 }] });
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByDisplayValue('Write your script');
    cancellableRun();
    await generateAgain();
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByText(CANCEL_NOTE)).toBeTruthy();
    expect(screen.getByText(/^Timing is approximate/)).toBeTruthy();
    await action();
    await waitFor(() => expect(screen.queryByText(CANCEL_NOTE)).toBeNull());
    expect(screen.getByText(/^Timing is approximate/)).toBeTruthy();
  });

  /** A native run that never settles, not even on Cancel; returns each run's late resolve and progress. */
  function stuckRun() {
    const runs: { resolve: (v: unknown) => void; signal: AbortSignal; onProgress: (n: number, t: number) => void }[] = [];
    mockTranscribe.mockImplementation(
      (_uri: string, _locale: string, opts: { signal: AbortSignal; onProgress: (n: number, t: number) => void }) =>
        new Promise((resolve) => runs.push({ resolve, signal: opts.signal, onProgress: opts.onProgress })),
    );
    return runs;
  }

  it('leaves the first Generate on Cancel even if transcription never settles, and ignores a late result', async () => {
    await setupTake();
    const runs = stuckRun();
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await waitFor(() => expect(runs).toHaveLength(1));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(screen.queryByTestId('captions-working')).toBeNull();
    expect(screen.getByText(CANCEL_NOTE)).toBeTruthy();
    expect(runs[0]!.signal.aborted).toBe(true);
    // The stuck run does not block the next one, and its late progress and result change nothing.
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(runs).toHaveLength(2));
    await act(async () => {
      runs[0]!.onProgress(2, 6);
      runs[0]!.resolve(timedResult);
    });
    expect(screen.getByTestId('captions-working')).toBeTruthy();
    expect(screen.queryByText('Part 2 of 6')).toBeNull();
    expect(screen.queryByDisplayValue('Write your script')).toBeNull();
    // The late run does not free the lock the current one holds, and the current one still applies.
    await act(async () => runs[1]!.resolve(timedResult));
    expect(await screen.findByDisplayValue('Write your script')).toBeTruthy();
  });

  it('brings the kept captions back on Cancel even if transcription never settles, and ignores a late result', async () => {
    await openStored();
    const runs = stuckRun();
    await generateAgain();
    await waitFor(() => expect(runs).toHaveLength(1));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(screen.queryByTestId('captions-working')).toBeNull();
    expect(screen.getByDisplayValue('my hand-edited words')).toBeTruthy();
    expect(screen.getByText(CANCEL_NOTE)).toBeTruthy();
    expect(runs[0]!.signal.aborted).toBe(true);
    await act(async () => runs[0]!.resolve(timedResult));
    expect(screen.getByDisplayValue('my hand-edited words')).toBeTruthy();
    expect(screen.queryByDisplayValue('Write your script')).toBeNull();
    expect(screen.getByText(CANCEL_NOTE)).toBeTruthy();
    expect(preventRemove().mock.calls.at(-1)?.[0]).toBe(false);
  });

  it('still replaces the captions when a later Generate again succeeds', async () => {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'my hand-edited words' }], 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue('my hand-edited words');
    cancellableRun();
    await generateAgain();
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    await screen.findByDisplayValue('my hand-edited words');
    mockTranscribe.mockReset();
    mockTranscribe.mockResolvedValue(timedResult);
    await generateAgain();
    expect(await screen.findByDisplayValue('Write your script')).toBeTruthy();
    expect(screen.queryByDisplayValue('my hand-edited words')).toBeNull();
    expect(screen.queryByText('Caption generation was cancelled.')).toBeNull();
    expect(preventRemove().mock.calls.at(-1)?.[0]).toBe(true);
    // A failure after that brings back the new captions, not the ones they replaced.
    mockTranscribe.mockRejectedValue(new Error('recognizer crashed'));
    await generateAgain();
    expect(await screen.findByDisplayValue('Write your script')).toBeTruthy();
    expect(screen.queryByDisplayValue('my hand-edited words')).toBeNull();
  });
});

describe('Captions editor: captions that finish while the app is in the background', () => {
  let appState: ReturnType<typeof captureAppState>;
  let originalState: unknown;
  beforeEach(() => {
    appState = captureAppState();
    originalState = require('react-native').AppState.currentState;
  });
  afterEach(() => {
    appState.restore();
    require('react-native').AppState.currentState = originalState;
  });

  /** Generate with a recognizer that finishes only when the test says so. */
  async function generateDeferred() {
    const r = await setupTake();
    let finish!: (v: typeof timedResult) => void;
    mockTranscribe.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const realSave = mockRepos.recordings.saveCaptions.bind(mockRepos.recordings);
    const saveCaptions = jest.spyOn(mockRepos.recordings, 'saveCaptions');
    const Captions = require('../captions/[id]').default;
    const view = await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    return { r, saveCaptions, realSave, view, finish: (v: typeof timedResult) => act(async () => finish(v)) };
  }
  const goToBackground = async () => {
    require('react-native').AppState.currentState = 'background';
    await appState.background();
  };

  it('saves them once, though no background event comes after they are ready (the OS may close the app)', async () => {
    const { r, saveCaptions, finish } = await generateDeferred();
    await goToBackground(); // while still generating: nothing to save yet
    await finish(timedResult);
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => c.text)).toEqual(['Write your script']));
    await act(async () => {});
    expect(saveCaptions).toHaveBeenCalledTimes(1);
    expect((saveCaptions.mock.calls[0]![1] as { text: string }[]).map((c) => c.text)).toEqual(['Write your script']);
    saveCaptions.mockRestore();
  });

  it('does not write them twice when a background event comes while that save is still writing', async () => {
    const { r, saveCaptions, realSave, finish } = await generateDeferred();
    await goToBackground();
    let release!: () => void;
    saveCaptions.mockImplementation(async (...a) => {
      await new Promise<void>((resolve) => (release = resolve));
      return realSave(...a);
    });
    await finish(timedResult);
    await waitFor(() => expect(saveCaptions).toHaveBeenCalledTimes(1));
    await appState.background();
    await act(async () => release());
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.length).toBeGreaterThan(0));
    await appState.background();
    await act(async () => {});
    expect(saveCaptions).toHaveBeenCalledTimes(1);
    saveCaptions.mockRestore();
  });

  it('saves them when they finish while the app is inactive (the app switcher), with no event after', async () => {
    const { r, saveCaptions, finish } = await generateDeferred();
    require('react-native').AppState.currentState = 'inactive';
    await appState.inactive();
    await finish(timedResult);
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => c.text)).toEqual(['Write your script']));
    await act(async () => {});
    expect(saveCaptions).toHaveBeenCalledTimes(1);
    saveCaptions.mockRestore();
  });

  it('writes once when the app goes inactive and then to the background', async () => {
    const { r, saveCaptions, realSave, finish } = await generateDeferred();
    await finish(timedResult);
    await screen.findByDisplayValue('Write your script');
    expect(saveCaptions).not.toHaveBeenCalled();
    let release!: () => void;
    saveCaptions.mockImplementation(async (...a) => {
      await new Promise<void>((resolve) => (release = resolve));
      return realSave(...a);
    });
    require('react-native').AppState.currentState = 'inactive';
    await appState.inactive();
    await waitFor(() => expect(saveCaptions).toHaveBeenCalledTimes(1));
    // iOS follows 'inactive' with 'background' while the first write is still going.
    require('react-native').AppState.currentState = 'background';
    await appState.background();
    await act(async () => release());
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.length).toBeGreaterThan(0));
    // And once it is written, the screen is no longer dirty: a later event writes nothing.
    await appState.background();
    await act(async () => {});
    expect(saveCaptions).toHaveBeenCalledTimes(1);
    saveCaptions.mockRestore();
  });

  it('does not save them by itself while the app is open', async () => {
    const { r, saveCaptions, finish } = await generateDeferred();
    require('react-native').AppState.currentState = 'active';
    await finish(timedResult);
    await screen.findByDisplayValue('Write your script');
    await act(async () => {});
    expect(saveCaptions).not.toHaveBeenCalled();
    expect((await mockRepos.recordings.get(r.id))?.cues).toBeFalsy();
    saveCaptions.mockRestore();
  });

  it('does not save them after the screen was closed', async () => {
    const { saveCaptions, view, finish } = await generateDeferred();
    await goToBackground();
    await view.unmount();
    await finish(timedResult);
    await act(async () => {});
    expect(saveCaptions).not.toHaveBeenCalled();
    saveCaptions.mockRestore();
  });
});

describe('Captions editor: editing tools (B115)', () => {
  async function openSaved(cues: { id: string; startMs: number; endMs: number; text: string }[]) {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, cues, 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue(cues[0]!.text);
    return r;
  }
  const two = [
    { id: 'c1', startMs: 0, endMs: 1000, text: 'hello there' },
    { id: 'c2', startMs: 1000, endMs: 2000, text: 'second one' },
  ];
  const undo = () => screen.getByTestId('captions-undo');

  it('nudges one caption’s start and end, trimming the touching neighbour, and saves it', async () => {
    const r = await openSaved(two);
    await fireEvent.press(screen.getAllByLabelText('Adjust timing')[0]!);
    expect(screen.getByText('Start 0:00.0')).toBeTruthy();
    expect(screen.getByText('End 0:01.0')).toBeTruthy();
    // The first caption already starts at 0.
    expect(screen.getByLabelText('Start 0.1 seconds earlier').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByLabelText('End 0.1 seconds later'));
    expect(screen.getByText('End 0:01.1')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Start 0.1 seconds later'));
    expect(screen.getByText('Start 0:00.1')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () =>
      expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => [c.startMs, c.endMs])).toEqual([
        [100, 1100],
        [1100, 2000],
      ]),
    );
  });

  it('shows the total shift and undoes shifts, nudges, text edits, deletes and merges', async () => {
    await openSaved(two);
    expect(undo().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Not shifted')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds later'));
    await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds later'));
    expect(screen.getByText('Shifted 0.2 s later')).toBeTruthy();
    // Shifting earlier stops at 0: the readout shows what was really applied.
    for (let i = 0; i < 4; i++) await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds earlier'));
    expect(screen.getByText('Not shifted')).toBeTruthy();
    // One undo restores a run of shift taps.
    await fireEvent.press(undo());
    expect(screen.getByText('Not shifted')).toBeTruthy();
    expect(undo().props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(screen.getByDisplayValue('hello there'), 'hello there!');
    await fireEvent.changeText(screen.getByDisplayValue('hello there!'), 'hello there!!');
    await fireEvent.press(screen.getAllByLabelText('Delete caption')[1]!);
    expect(screen.queryByDisplayValue('second one')).toBeNull();
    await fireEvent.press(undo());
    expect(screen.getByDisplayValue('second one')).toBeTruthy();
    // Typing in one caption is one step.
    await fireEvent.press(undo());
    expect(screen.getByDisplayValue('hello there')).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Merge with next')[0]!);
    expect(screen.getByDisplayValue('hello there second one')).toBeTruthy();
    await fireEvent.press(undo());
    expect(screen.getByDisplayValue('hello there')).toBeTruthy();

    await fireEvent.press(screen.getAllByLabelText('Adjust timing')[1]!);
    await fireEvent.press(screen.getByLabelText('Start 0.1 seconds earlier'));
    expect(screen.getByText('Start 0:00.9')).toBeTruthy();
    await fireEvent.press(undo());
    expect(screen.getByText('Start 0:01.0')).toBeTruthy();
  });

  // VoiceOver ignores accessibilityLiveRegion: the new shift total and the nudged edge are announced.
  it('announces the new shift total and the nudged start or end on iOS, not on first render', async () => {
    const { AccessibilityInfo } = require('react-native');
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    said.mockClear();
    try {
      await openSaved(two);
      const timing = /shift|Start |End /i;
      expect(said.mock.calls.map((c) => c[0] as string).filter((m) => timing.test(m))).toEqual([]);
      await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds later'));
      expect(said).toHaveBeenLastCalledWith('Shifted 0.1 s later');
      await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds earlier'));
      expect(said).toHaveBeenLastCalledWith('Not shifted');
      await fireEvent.press(screen.getAllByLabelText('Adjust timing')[0]!);
      await fireEvent.press(screen.getByLabelText('End 0.1 seconds later'));
      expect(said).toHaveBeenLastCalledWith('End 0:01.1');
      await fireEvent.press(screen.getByLabelText('Start 0.1 seconds later'));
      expect(said).toHaveBeenLastCalledWith('Start 0:00.1');
    } finally {
      said.mockRestore();
    }
  });

  it('finds and replaces in every caption, and undoes it', async () => {
    await openSaved([
      { id: 'c1', startMs: 0, endMs: 1000, text: 'Acme is great' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'use acme daily' },
    ]);
    await fireEvent.press(screen.getByLabelText('Find and replace'));
    expect(screen.getByLabelText('Replace all').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('Find'), 'acme');
    expect(screen.getByText('2 matches')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Replace with'), 'Cue');
    await fireEvent.press(screen.getByLabelText('Replace all'));
    expect(screen.getByDisplayValue('Cue is great')).toBeTruthy();
    expect(screen.getByDisplayValue('use Cue daily')).toBeTruthy();
    expect(screen.getByText('Replaced 2')).toBeTruthy();
    await fireEvent.press(undo());
    expect(screen.getByDisplayValue('Acme is great')).toBeTruthy();
    expect(screen.getByDisplayValue('use acme daily')).toBeTruthy();
    // Bug hunt: 'Replaced 2' outlived the Undo while both matches were back and Replace all was enabled.
    expect(screen.queryByText('Replaced 2')).toBeNull();
    expect(screen.getByText('2 matches')).toBeTruthy();
    expect(screen.getByLabelText('Replace all').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('shows the replaced count only until the captions change again', async () => {
    await openSaved([
      { id: 'c1', startMs: 0, endMs: 1000, text: 'Acme is great' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'use acme daily' },
    ]);
    await fireEvent.press(screen.getByLabelText('Find and replace'));
    await fireEvent.changeText(screen.getByLabelText('Find'), 'acme');
    await fireEvent.changeText(screen.getByLabelText('Replace with'), 'Cue');
    await fireEvent.press(screen.getByLabelText('Replace all'));
    expect(screen.getByText('Replaced 2')).toBeTruthy();
    // A later edit brings a match back: the status counts it.
    await fireEvent.changeText(screen.getByDisplayValue('use Cue daily'), 'use acme daily');
    expect(screen.queryByText('Replaced 2')).toBeNull();
    expect(screen.getByText('1 match')).toBeTruthy();
  });

  // Bug hunt: clearing every caption's text (instead of the trash icon) saved cues with text '',
  // which Export then offered as an empty SRT file, an empty copy and a burn-in with nothing to draw.
  it('saves captions whose text was cleared as no captions', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const r = await openSaved(two);
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), '');
    await fireEvent.changeText(screen.getByDisplayValue('second one'), '  ');
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(() => expect(require('expo-router').router.back).toHaveBeenCalled());
    expect((await mockRepos.recordings.get(r.id))?.cues).toEqual([]);
    // Nothing is stored any more, so Generate again has nothing to replace and does not ask.
    await fireEvent.press(screen.getByLabelText('Generate again'));
    expect(alert).not.toHaveBeenCalled();
    expect(await screen.findByLabelText('Generate captions')).toBeTruthy();
    alert.mockRestore();
  });

  it('drops only the cleared captions on save and keeps the rest', async () => {
    const r = await openSaved(two);
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), ' ');
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => c.text)).toEqual(['second one']));
  });

  it('splits at the cursor, falls back to the middle without one, and undoes the split', async () => {
    await openSaved([{ id: 'c1', startMs: 0, endMs: 3000, text: 'one two three four five' }]);
    await fireEvent.press(screen.getByLabelText('Split'));
    expect(screen.getByDisplayValue('one two three')).toBeTruthy();
    expect(screen.getByDisplayValue('four five')).toBeTruthy();
    await fireEvent.press(undo());
    const field = screen.getByDisplayValue('one two three four five');
    await fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start: 4, end: 4 } } });
    expect(screen.getByLabelText('Split').props.accessibilityHint).toBe('Splits the caption where the cursor is, or in the middle.');
    await fireEvent.press(screen.getByLabelText('Split'));
    expect(screen.getByDisplayValue('one')).toBeTruthy();
    expect(screen.getByDisplayValue('two three four five')).toBeTruthy();
    await fireEvent.press(undo());
    expect(screen.getByDisplayValue('one two three four five')).toBeTruthy();
  });

  it('works in Hebrew: translated controls and a split at the cursor in right-to-left text', async () => {
    const { setLanguage } = require('../../localization/i18n');
    const { he } = require('../../localization/he');
    setLanguage('he');
    try {
      await openSaved([{ id: 'c1', startMs: 0, endMs: 2000, text: 'שלום עולם יפה' }]);
      expect(screen.getByText(he.captions.shiftNone)).toBeTruthy();
      await fireEvent(screen.getByDisplayValue('שלום עולם יפה'), 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });
      await fireEvent.press(screen.getByLabelText(he.captions.split));
      expect(screen.getByDisplayValue('שלום')).toBeTruthy();
      expect(screen.getByDisplayValue('עולם יפה')).toBeTruthy();
      await fireEvent.press(screen.getAllByLabelText(he.captions.adjustTiming)[0]!);
      expect(screen.getByLabelText(he.a11y.endLater)).toBeTruthy();
      expect(screen.getByLabelText(he.captions.undo)).toBeTruthy();
    } finally {
      setLanguage('en');
    }
  });
});

describe('Captions editor: follow-ups (dirty state, cursors, timing panel, take length)', () => {
  async function openSaved(cues: { id: string; startMs: number; endMs: number; text: string }[]) {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, cues, 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue(cues[0]!.text);
    return r;
  }
  const preventRemove = () => jest.mocked(require('expo-router/react-navigation').usePreventRemove).mock.calls.at(-1)?.[0];
  const undo = () => screen.getByTestId('captions-undo');

  it('asks before leaving only when the captions really differ from what was loaded or saved', async () => {
    await openSaved([{ id: 'c1', startMs: 0, endMs: 1000, text: 'hello' }]);
    expect(preventRemove()).toBe(false);
    // Split on a one-word caption and a shift earlier that is clamped to 0 change nothing.
    await fireEvent.press(screen.getByLabelText('Split'));
    expect(preventRemove()).toBe(false);
    await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds earlier'));
    expect(preventRemove()).toBe(false);
    // An edit asks; undoing back to the loaded captions does not.
    await fireEvent.changeText(screen.getByDisplayValue('hello'), 'hello!');
    expect(preventRemove()).toBe(true);
    await fireEvent.press(undo());
    expect(screen.getByDisplayValue('hello')).toBeTruthy();
    expect(preventRemove()).toBe(false);
    // Typing it back by hand, or a trailing space while typing, is no change either.
    await fireEvent.changeText(screen.getByDisplayValue('hello'), 'hello ');
    expect(preventRemove()).toBe(false);
    // Position counts too, and choosing the saved one again is no change.
    await fireEvent.press(screen.getByLabelText('Top'));
    expect(preventRemove()).toBe(true);
    await fireEvent.press(screen.getByLabelText('Bottom'));
    expect(preventRemove()).toBe(false);
    // After a save, the saved captions are the new reference.
    await fireEvent.changeText(screen.getByDisplayValue('hello '), 'bye');
    expect(preventRemove()).toBe(true);
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(() => expect(preventRemove()).toBe(false));
  });

  it('keeps generated captions unsaved (asks before leaving) even after an undo', async () => {
    await setupTake();
    mockTranscribe.mockResolvedValue(timedResult);
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await fireEvent.press(await screen.findByLabelText('Generate captions'));
    await screen.findByLabelText('Save captions');
    expect(preventRemove()).toBe(true);
    await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds later'));
    await fireEvent.press(undo());
    expect(preventRemove()).toBe(true);
  });

  it('forgets cursor positions that Replace all made stale', async () => {
    await openSaved([{ id: 'c1', startMs: 0, endMs: 2000, text: 'aaa bbb ccc ddd' }]);
    await fireEvent(screen.getByDisplayValue('aaa bbb ccc ddd'), 'selectionChange', { nativeEvent: { selection: { start: 4, end: 4 } } });
    await fireEvent.press(screen.getByLabelText('Find and replace'));
    await fireEvent.changeText(screen.getByLabelText('Find'), 'aaa');
    await fireEvent.changeText(screen.getByLabelText('Replace with'), 'a');
    await fireEvent.press(screen.getByLabelText('Replace all'));
    // The old cursor (offset 4) would now cut "bbb"; without it, Split uses the middle.
    await fireEvent.press(screen.getByLabelText('Split'));
    expect(screen.getByDisplayValue('a bbb')).toBeTruthy();
    expect(screen.getByDisplayValue('ccc ddd')).toBeTruthy();
  });

  it('forgets cursor positions that an undo made stale', async () => {
    await openSaved([{ id: 'c1', startMs: 0, endMs: 2000, text: 'aaa bbb ccc ddd' }]);
    await fireEvent.press(screen.getByLabelText('Find and replace'));
    await fireEvent.changeText(screen.getByLabelText('Find'), 'aaa');
    await fireEvent.changeText(screen.getByLabelText('Replace with'), 'a');
    await fireEvent.press(screen.getByLabelText('Replace all'));
    await fireEvent(screen.getByDisplayValue('a bbb ccc ddd'), 'selectionChange', { nativeEvent: { selection: { start: 2, end: 2 } } });
    await fireEvent.press(undo());
    await fireEvent.press(screen.getByLabelText('Split'));
    expect(screen.getByDisplayValue('aaa bbb')).toBeTruthy();
    expect(screen.getByDisplayValue('ccc ddd')).toBeTruthy();
  });

  it('forgets the cursor position of a caption that was merged', async () => {
    await openSaved([
      { id: 'c1', startMs: 0, endMs: 1000, text: 'hello there' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'second one' },
    ]);
    await fireEvent(screen.getByDisplayValue('hello there'), 'selectionChange', { nativeEvent: { selection: { start: 6, end: 6 } } });
    await fireEvent.press(screen.getAllByLabelText('Merge with next')[0]!);
    await fireEvent.press(screen.getAllByLabelText('Split')[0]!);
    expect(screen.getByDisplayValue('hello there')).toBeTruthy();
    expect(screen.getByDisplayValue('second one')).toBeTruthy();
  });

  // A typed Return is collapsed to a space at once, but the field reports the cursor in the raw text
  // (7 in "hello \nworld"), before or after the change depending on the platform.
  it.each([
    ['change then selection', 'change'],
    ['selection then change', 'selection'],
  ])('splits where the cursor is after typed whitespace was collapsed (%s)', async (_name, first) => {
    await openSaved([{ id: 'c1', startMs: 0, endMs: 2000, text: 'hello world' }]);
    const field = screen.getByDisplayValue('hello world');
    const select = () => fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start: 7, end: 7 } } });
    if (first === 'selection') await select();
    await fireEvent.changeText(field, 'hello \nworld');
    if (first === 'change') await select();
    expect(screen.getByDisplayValue('hello world')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Split'));
    expect(screen.getByDisplayValue('hello')).toBeTruthy();
    expect(screen.getByDisplayValue('world')).toBeTruthy();
  });

  it('tells screen readers whether a caption’s timing panel is open', async () => {
    await openSaved([{ id: 'c1', startMs: 0, endMs: 1000, text: 'hello' }]);
    expect(screen.getByLabelText('Adjust timing').props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(screen.getByLabelText('Adjust timing'));
    expect(screen.getByLabelText('Adjust timing').props.accessibilityState).toMatchObject({ expanded: true });
  });

  it('does not move the last caption’s end past the end of the take', async () => {
    // setupTake records a 4 s take.
    await openSaved([{ id: 'c1', startMs: 0, endMs: 3950, text: 'hello' }]);
    await fireEvent.press(screen.getByLabelText('Adjust timing'));
    await fireEvent.press(screen.getByLabelText('End 0.1 seconds later'));
    expect(screen.getByText('End 0:04.0')).toBeTruthy();
    expect(screen.getByLabelText('End 0.1 seconds later').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('does not shift captions past the end of the take, and the shift total stays what was applied', async () => {
    // setupTake records a 4 s take; the last caption ends 0.15 s before its end.
    const r = await openSaved([
      { id: 'c1', startMs: 0, endMs: 1000, text: 'hello' },
      { id: 'c2', startMs: 3000, endMs: 3850, text: 'bye' },
    ]);
    const later = () => screen.getByLabelText('Shift all captions 0.1 seconds later');
    expect(later().props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(later());
    expect(screen.getByText('Shifted 0.1 s later')).toBeTruthy();
    // Only 0.05 s of room is left: the shift stops at the end of the take.
    await fireEvent.press(later());
    expect(screen.getByText('Shifted 0.15 s later')).toBeTruthy();
    expect(later().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(later());
    expect(screen.getByText('Shifted 0.15 s later')).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Adjust timing')[1]!);
    expect(screen.getByText('End 0:04.0')).toBeTruthy();
    // Shifting earlier is still possible and enables Shift later again.
    await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds earlier'));
    expect(screen.getByText('Shifted 0.05 s later')).toBeTruthy();
    expect(later().props.accessibilityState).toMatchObject({ disabled: false });
    // One undo restores the run of shift taps.
    await fireEvent.press(undo());
    expect(screen.getByText('Not shifted')).toBeTruthy();
    expect(screen.getByText('End 0:03.8')).toBeTruthy();
    await fireEvent.press(later());
    await fireEvent.press(later());
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () =>
      expect((await mockRepos.recordings.get(r.id))?.cues?.map((c) => [c.startMs, c.endMs])).toEqual([
        [150, 1150],
        [3150, 4000],
      ]),
    );
  });

  // Delete all returns to Home over this editor: the take is gone, so leaving is not held and
  // nothing is saved into its row. Once Home clears the flag, unsaved edits are guarded again.
  it('lets Delete all leave without asking or saving, and asks again once the flag is cleared', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const saveCaptions = jest.spyOn(mockRepos.recordings, 'saveCaptions');
    await openSaved([{ id: 'c1', startMs: 0, endMs: 1000, text: 'hello' }]);
    await fireEvent.changeText(screen.getByDisplayValue('hello'), 'hello!');
    expect(preventRemove()).toBe(true);
    type Prevent = (o: { data: { action: unknown }; repeat: () => void }) => void;
    const leave = async () => {
      const repeat = jest.fn();
      const callback = jest.mocked(require('expo-router/react-navigation').usePreventRemove).mock.calls.at(-1)?.[1] as Prevent;
      await act(async () => callback({ data: { action: { type: 'POP_TO' } }, repeat }));
      return repeat;
    };
    saveCaptions.mockClear();
    try {
      useSession.getState().markDataWiped();
      const repeat = await leave();
      expect(alert).not.toHaveBeenCalled();
      expect(repeat).toHaveBeenCalledTimes(1);
      expect(saveCaptions).not.toHaveBeenCalled();

      useSession.getState().clearDataWiped();
      await fireEvent.changeText(screen.getByDisplayValue('hello!'), 'hello again');
      expect(preventRemove()).toBe(true);
      const asked = await leave();
      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert.mock.calls[0]?.[0]).toBe('Save your caption changes?');
      expect(asked).not.toHaveBeenCalled();
    } finally {
      useSession.getState().clearDataWiped();
      alert.mockRestore();
    }
  });
});

describe('Captions editor: keyboard and safe area', () => {
  type HostNode = { type: unknown; props: Record<string, unknown>; parent: HostNode | null };
  const ancestors = (n: HostNode) => {
    const out: HostNode[] = [];
    for (let p = n.parent; p; p = p.parent) out.push(p);
    return out;
  };

  it('keeps the edited caption and the Save footer above the keyboard and clear of the home indicator', async () => {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'hello' }], 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue('hello');

    const footer = screen.getByTestId('captions-save') as unknown as HostNode;
    const list = screen.getByTestId('captions-list') as unknown as HostNode;
    // The list lets the keyboard be dragged away and keeps taps on the controls while it is up.
    expect(list.props.keyboardDismissMode).toBe('interactive');
    expect(list.props.keyboardShouldPersistTaps).toBe('handled');
    // Like Screen: the list and the pinned footer sit in one keyboard-avoiding view, so the footer rides
    // on top of the keyboard and the list shrinks with it (the last cues can scroll above it).
    const avoider = screen.getByTestId('captions-keyboard') as unknown as HostNode;
    expect(ancestors(footer)).toContain(avoider);
    expect(ancestors(list)).toContain(avoider);
    // The footer is padded by the bottom inset (home indicator / Android navigation bar).
    const safe = ancestors(footer).find((n) => n.type === 'RNCSafeAreaView');
    expect(safe?.props.edges).toMatchObject({ bottom: 'additive', left: 'additive', right: 'additive' });
    expect(ancestors(avoider)).toContain(safe);
  });
});

// Bug hunt: typing a word-timed caption back to its text left the editor dirty and saved it without
// its word timing; a keystroke that changed nothing (a second space) added an empty Undo step and
// cleared the 'Replaced N' status.
describe('Captions editor: edits that change nothing', () => {
  const timedCues = () => [
    {
      id: 'c1',
      startMs: 0,
      endMs: 1000,
      text: 'hello there',
      words: [
        { text: 'hello', startMs: 0, endMs: 400 },
        { text: 'there', startMs: 450, endMs: 900 },
      ],
    },
    { id: 'c2', startMs: 1000, endMs: 2000, text: 'second one' },
  ];
  async function openSaved(cues: { id: string; startMs: number; endMs: number; text: string }[]) {
    const r = await setupTake();
    await mockRepos.recordings.saveCaptions(r.id, cues, 'clean', 'lower');
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    await screen.findByDisplayValue(cues[0]!.text);
    return r;
  }
  const preventRemove = () => jest.mocked(require('expo-router/react-navigation').usePreventRemove).mock.calls.at(-1)?.[0];
  const undo = () => screen.getByTestId('captions-undo');

  it('is not dirty after typing a word-timed caption back to its text, and saves its word timing unchanged', async () => {
    const r = await openSaved(timedCues());
    expect(preventRemove()).toBe(false);
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), 'hello there!');
    expect(preventRemove()).toBe(true);
    await fireEvent.changeText(screen.getByDisplayValue('hello there!'), 'hello there');
    expect(preventRemove()).toBe(false);
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.cues).toEqual(timedCues()));
  });

  it('gives the word timing back moved by a shift made while the text was changed', async () => {
    const r = await openSaved(timedCues());
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), 'hello there!');
    await fireEvent.press(screen.getByLabelText('Shift all captions 0.1 seconds later'));
    await fireEvent.changeText(screen.getByDisplayValue('hello there!'), 'hello there');
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () =>
      expect((await mockRepos.recordings.get(r.id))?.cues?.[0]).toEqual({
        id: 'c1',
        startMs: 100,
        endMs: 1100,
        text: 'hello there',
        words: [
          { text: 'hello', startMs: 100, endMs: 500 },
          { text: 'there', startMs: 550, endMs: 1000 },
        ],
      }),
    );
  });

  it('does not bring back word timing measured before a nudge of that caption', async () => {
    const r = await openSaved(timedCues());
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), 'hello there!');
    await fireEvent.press(screen.getAllByLabelText('Adjust timing')[0]!);
    await fireEvent.press(screen.getByLabelText('Start 0.1 seconds later'));
    await fireEvent.changeText(screen.getByDisplayValue('hello there!'), 'hello there');
    await fireEvent.press(screen.getByLabelText('Save captions'));
    await waitFor(async () =>
      expect((await mockRepos.recordings.get(r.id))?.cues?.[0]).toEqual({ id: 'c1', startMs: 100, endMs: 1000, text: 'hello there' }),
    );
  });

  it('adds no Undo step for a keystroke that collapses to the same text', async () => {
    await openSaved(timedCues());
    expect(undo().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), 'hello  there');
    expect(undo().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByDisplayValue('hello there'), 'hello \nthere');
    expect(undo().props.accessibilityState).toMatchObject({ disabled: true });
    expect(preventRemove()).toBe(false);
  });

  it('keeps the replaced count through a keystroke that changes nothing', async () => {
    await openSaved([
      { id: 'c1', startMs: 0, endMs: 1000, text: 'Acme is great' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'use acme daily' },
    ]);
    await fireEvent.press(screen.getByLabelText('Find and replace'));
    await fireEvent.changeText(screen.getByLabelText('Find'), 'acme');
    await fireEvent.changeText(screen.getByLabelText('Replace with'), 'Cue');
    await fireEvent.press(screen.getByLabelText('Replace all'));
    expect(screen.getByText('Replaced 2')).toBeTruthy();
    await fireEvent.changeText(screen.getByDisplayValue('use Cue daily'), 'use Cue  daily');
    expect(screen.getByText('Replaced 2')).toBeTruthy();
  });
});
