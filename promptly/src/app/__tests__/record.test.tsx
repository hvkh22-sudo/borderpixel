/**
 * @jest-environment node
 */
/*
 * Camera / record screen. VisionCamera, the speech recognizer, the native media module and the
 * file system are scriptable fakes; the database is real SQLite. Fake timers drive the
 * countdown, the recording timer and the Voice Follow stop delay.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Linking, Platform, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { FREE_ACCESS, LIMITS } from '../../features/monetization/entitlements';
import { INITIAL_FIRST_RUN } from '../../features/onboarding/firstRun';
import { setLanguage, t } from '../../localization/i18n';
import { USAGE_VF_KEY } from '../../hooks/useBootstrap';
import { setAnalyticsSink, type AnalyticsEvent } from '../../services/analytics';
import { useAccess } from '../../state/access';
import { useFirstRun } from '../../state/firstRun';
import { DEFAULT_PROMPTER, useSettings } from '../../state/settings';
import { useSpeakingRate } from '../../state/speakingRate';
import { AA, contrastRatio } from '../../theme/contrast';
import { createRepos, renderScreen, unnamedControls } from './testUtils';

// ---------------------------------------------------------------------------
// Harness state (names start with `mock` so jest.mock factories may read them).

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockParams: Record<string, string> = {};
const mockFocused = { value: true };
/** The Stack navigation of Record's route (useNavigation) and the actions dispatched through it. */
const mockNavigation = { dispatch: jest.fn(), isFocused: () => mockFocused.value, getState: () => ({ key: 'root-stack' }) };

/** In-memory file system: file:// uri -> size in bytes. */
const mockFs = new Map<string, number>();
const mockDisk = { free: 50 * 1024 ** 3 };
const mockFileUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);

type Finished = (filePath: string, reason: 'stopped' | 'max-duration-reached' | 'max-file-size-reached') => void;

class MockRecorder {
  onFinished: Finished | null = null;
  onError: ((e: Error) => void) | null = null;
  stopCalls = 0;
  /** The video output that created this recorder. */
  output: unknown;
  constructor(readonly filePath: string) {}
  async startRecording(onFinished: Finished, onError: (e: Error) => void) {
    this.onFinished = onFinished;
    this.onError = onError;
    if (mockCam.startGate) await mockCam.startGate;
    mockFs.set(mockFileUri(this.filePath), 1000);
  }
  async stopRecording() {
    this.stopCalls++;
    // The native recorder reports "finished" asynchronously after stop resolves.
    if (mockCam.autoFinish) void Promise.resolve().then(() => this.finish());
  }
  finish(reason: Parameters<Finished>[1] = 'stopped') {
    mockFs.set(mockFileUri(this.filePath), 5000);
    this.onFinished?.(this.filePath, reason);
  }
  fail(error = new Error('encoder died')) {
    this.onError?.(error);
  }
}

type Perm = { has: boolean; canRequest: boolean };
const mockCam = {
  perms: { camera: { has: true, canRequest: true } as Perm, mic: { has: true, canRequest: true } as Perm },
  listeners: new Set<() => void>(),
  requests: [] as string[],
  /** What the OS answers to requestPermission(); false = the user denied (or no dialog was shown). */
  grantOnRequest: { camera: true, mic: true },
  /**
   * Whether a denied request leaves the permission requestable: Android after the user denied a shown
   * dialog once (shouldShowRequestPermissionRationale true). False = denied for good, or no dialog shown.
   */
  canRequestAfterDenial: false,
  throwOnRequest: false,
  outputOptions: [] as { enableAudio?: boolean; targetResolution?: { width: number; height: number } }[],
  recorders: [] as MockRecorder[],
  startGate: null as Promise<void> | null,
  autoFinish: true,
  isActive: [] as boolean[],
  setPerm(kind: 'camera' | 'mic', p: Partial<Perm>) {
    this.perms = { ...this.perms, [kind]: { ...this.perms[kind], ...p } };
    this.listeners.forEach((l) => l());
  },
};

const mockSpeech = {
  /** Speech recognition permission as the OS reports it (denied + canAskAgain false = blocked). */
  perm: { granted: true, canAskAgain: true },
  listeners: new Map<string, Set<(e: unknown) => void>>(),
  start: jest.fn(),
  stop: jest.fn(),
  emit(name: string, e: unknown) {
    this.listeners.get(name)?.forEach((cb) => cb(e));
  },
};

const mockMedia = {
  keyListeners: new Set<(e: { key: string; repeat: boolean }) => void>(),
  setRemoteKeysEnabled: jest.fn(),
  bluetooth: false,
  /** How many times the screen asked the native module about Bluetooth audio. */
  bluetoothChecks: 0,
  muxAudio: jest.fn(async (_job: string, _video: string, _segments: { uri: string; offsetMs: number }[], output: string) => {
    mockFs.set(output, 6000);
    return output;
  }),
  /** Android audio focus: other apps' playback pauses during a take. */
  requestRecordingAudioFocus: jest.fn(() => true),
  abandonRecordingAudioFocus: jest.fn(() => true),
};

interface MockPrompterProps {
  script?: string;
  settings?: { fontSize: number };
  followCharOffset: number | null;
  highlightCharOffset?: number;
  playing: boolean;
  mode: string;
  onTapChar(c: number): void;
  onEnd?(): void;
  onUserScroll?(charAtReadingLine?: number | null): void;
  onRestartFromEnd?(): void;
}
const mockPrompter = {
  props: null as MockPrompterProps | null,
  /** Timed: the stand-in sits at the end of the script (set by reachEnd). */
  atEnd: false,
  handle: { restart: jest.fn(), jumpToChar: jest.fn(), nudgeLines: jest.fn() },
  capture(props: MockPrompterProps) {
    mockPrompter.props = props;
  },
};

let mockUuid = 0;

// ---------------------------------------------------------------------------
// Module mocks.

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockRouter.push(...a),
    replace: (...a: unknown[]) => mockRouter.replace(...a),
    back: (...a: unknown[]) => mockRouter.back(...a),
  },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => mockFocused.value,
  useNavigation: () => mockNavigation,
  useRoute: () => ({ key: 'record-route', name: 'record/[id]' }),
}));
// B86: large-text tests set a window; every other test keeps the preset's default window.
let mockDims: { width: number; height: number; scale: number; fontScale: number } | null = null;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  const actual = jest.requireActual('react-native/Libraries/Utilities/useWindowDimensions').default;
  return { __esModule: true, default: () => mockDims ?? actual() };
});
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
// A host stand-in that exposes the style each mounted StatusBar asks for (the real one only talks to
// the native module, so a test could not see which style Record requests).
jest.mock('expo-status-bar', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { StatusBar: (props: { style?: string }) => React.createElement(View, { testID: 'status-bar', barStyle: props.style } as object) };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => `uuid${++mockUuid}` }));

jest.mock('expo-file-system', () => {
  const join = (base: string, name: string) => `${base.replace(/\/$/, '')}/${name}`;
  class Directory {
    uri: string;
    constructor(parent: { uri: string } | string, name?: string) {
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = `${name ? join(base, name) : base.replace(/\/$/, '')}/`;
    }
    exists = true;
    create() {}
    list() {
      return [];
    }
  }
  class File {
    uri: string;
    constructor(parent: { uri: string } | string, name?: string) {
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = name ? join(base, name) : base;
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    get name() {
      return this.uri.split('/').pop();
    }
    info() {
      return { size: mockFs.get(this.uri) };
    }
    async copy(dest: File) {
      mockFs.set(dest.uri, mockFs.get(this.uri) ?? 0);
    }
    async move(dest: File) {
      mockFs.set(dest.uri, mockFs.get(this.uri) ?? 0);
      mockFs.delete(this.uri);
      this.uri = dest.uri;
    }
    delete() {
      mockFs.delete(this.uri);
    }
  }
  return {
    File,
    Directory,
    Paths: {
      document: new Directory('file:///docs'),
      cache: new Directory('file:///cache'),
      get availableDiskSpace() {
        return mockDisk.free;
      },
    },
  };
});

jest.mock('react-native-vision-camera', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const usePerm = (kind: 'camera' | 'mic') => {
    const p = React.useSyncExternalStore(
      (l: () => void) => {
        mockCam.listeners.add(l);
        return () => mockCam.listeners.delete(l);
      },
      () => mockCam.perms[kind],
    ) as Perm;
    return {
      hasPermission: p.has,
      canRequestPermission: p.canRequest,
      requestPermission: async () => {
        mockCam.requests.push(kind);
        if (mockCam.throwOnRequest) throw new Error('No Activity!');
        const granted = mockCam.grantOnRequest[kind];
        mockCam.setPerm(kind, granted ? { has: true } : { has: false, canRequest: mockCam.canRequestAfterDenial });
        return granted;
      },
    };
  };
  // VisionCamera's raw status, read straight from the native module (what the hooks are built on).
  const status = (p: Perm) => (p.has ? 'authorized' : p.canRequest ? 'not-determined' : 'denied');
  return {
    VisionCamera: {
      createVideoOutput: (opts: { enableAudio?: boolean }) => {
        mockCam.outputOptions.push(opts);
        const output = {
          createRecorder: async (settings: { filePath: string }) => {
            const r = new MockRecorder(settings.filePath);
            r.output = output;
            mockCam.recorders.push(r);
            return r;
          },
        };
        return output;
      },
      get cameraPermissionStatus() {
        return status(mockCam.perms.camera);
      },
      get microphonePermissionStatus() {
        return status(mockCam.perms.mic);
      },
    },
    Camera: (props: {
      isActive: boolean;
      device?: string;
      outputs?: unknown[];
      constraints?: unknown[];
      onStarted?: () => void;
      onError?: (e: Error) => void;
      onInterruptionStarted?: (reason: string) => void;
      onInterruptionEnded?: () => void;
    }) => {
      mockCam.isActive.push(props.isActive);
      const onStarted = React.useRef(props.onStarted);
      React.useEffect(() => onStarted.current?.(), []);
      // `device`, `outputs` and `constraints` are passed through so tests can read which side the
      // screen opened and how it asks VisionCamera to pick a format.
      return React.createElement(View, {
        testID: 'camera',
        device: props.device,
        outputs: props.outputs,
        constraints: props.constraints,
        onStarted: props.onStarted,
        onError: props.onError,
        onInterruptionStarted: props.onInterruptionStarted,
        onInterruptionEnded: props.onInterruptionEnded,
      } as object);
    },
    useCameraPermission: () => usePerm('camera'),
    useMicrophonePermission: () => usePerm('mic'),
  };
});

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: () => true,
    supportsRecording: () => true,
    supportsOnDeviceRecognition: () => true,
    getPermissionsAsync: () => Promise.resolve(mockSpeech.perm),
    requestPermissionsAsync: () => Promise.resolve({ granted: mockSpeech.perm.granted }),
    start: (o: unknown) => mockSpeech.start(o),
    stop: () => mockSpeech.stop(),
    addListener: (name: string, cb: (e: unknown) => void) => {
      const set = mockSpeech.listeners.get(name) ?? new Set();
      set.add(cb);
      mockSpeech.listeners.set(name, set);
      return { remove: () => set.delete(cb) };
    },
  },
  AVAudioSessionCategory: {},
  AVAudioSessionCategoryOptions: {},
  AVAudioSessionMode: {},
  AudioEncodingAndroid: { ENCODING_PCM_16BIT: 2 },
}));

// The real nativeMedia facade runs over a fake `PromptlyMedia` native module.
jest.mock('expo', () => {
  const actual = jest.requireActual('expo');
  return {
    ...actual,
    requireOptionalNativeModule: (name: string) =>
      name === 'PromptlyMedia'
        ? {
            setRemoteKeysEnabled: (on: boolean) => mockMedia.setRemoteKeysEnabled(on),
            bluetoothAudioConnected: () => {
              mockMedia.bluetoothChecks += 1;
              return mockMedia.bluetooth;
            },
            muxAudio: (...a: Parameters<typeof mockMedia.muxAudio>) => mockMedia.muxAudio(...a),
            requestRecordingAudioFocus: () => mockMedia.requestRecordingAudioFocus(),
            abandonRecordingAudioFocus: () => mockMedia.abandonRecordingAudioFocus(),
            cancel: () => {},
            addListener: (event: string, cb: (e: { key: string; repeat: boolean }) => void) => {
              if (event === 'onRemoteKey') mockMedia.keyListeners.add(cb);
              return { remove: () => mockMedia.keyListeners.delete(cb) };
            },
          }
        : actual.requireOptionalNativeModule(name),
  };
});

// The real Teleprompter animates with Reanimated; a prop-recording stand-in keeps these tests
// about the camera screen (its own behaviour is covered by teleprompter tests).
jest.mock('../../features/teleprompter/Teleprompter', () => {
  const React = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    Teleprompter: React.forwardRef(function MockTeleprompter(props: MockPrompterProps, ref: unknown) {
      mockPrompter.capture(props);
      React.useImperativeHandle(ref, () => mockPrompter.handle);
      // Like the real prompter: Timed play from the end of the script starts over from the top.
      React.useEffect(() => {
        if (props.mode !== 'timed' || !props.playing || !mockPrompter.atEnd) return;
        mockPrompter.atEnd = false;
        props.onRestartFromEnd?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [props.mode, props.playing]);
      return React.createElement(Text, { testID: 'prompter' }, `follow:${props.followCharOffset} playing:${props.playing}`);
    }),
  };
});

// ---------------------------------------------------------------------------

const SCRIPT = 'Hello and welcome to the channel. Today we talk about cameras, lights and sound for creators.';
let events: (AnalyticsEvent & { t: number })[] = [];
let appStateHandler: ((s: string) => void) | null = null;

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  mockRepos = await createRepos();
  mockRouter.push.mockClear();
  mockRouter.replace.mockClear();
  mockRouter.back.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockFocused.value = true;
  mockNavigation.dispatch.mockClear();
  mockFs.clear();
  mockDisk.free = 50 * 1024 ** 3;
  mockCam.perms = { camera: { has: true, canRequest: true }, mic: { has: true, canRequest: true } };
  mockCam.requests = [];
  mockCam.grantOnRequest = { camera: true, mic: true };
  mockCam.canRequestAfterDenial = false;
  mockCam.throwOnRequest = false;
  mockCam.outputOptions = [];
  mockCam.recorders = [];
  mockCam.startGate = null;
  mockCam.autoFinish = true;
  mockCam.isActive = [];
  mockSpeech.listeners.clear();
  mockSpeech.perm = { granted: true, canAskAgain: true };
  mockSpeech.start.mockClear();
  mockSpeech.stop.mockClear();
  mockMedia.keyListeners.clear();
  mockMedia.setRemoteKeysEnabled.mockClear();
  mockMedia.muxAudio.mockClear();
  mockMedia.requestRecordingAudioFocus.mockClear();
  mockMedia.abandonRecordingAudioFocus.mockClear();
  mockMedia.bluetoothChecks = 0;
  mockPrompter.props = null;
  mockPrompter.atEnd = false;
  Object.values(mockPrompter.handle).forEach((f) => f.mockClear());
  mockUuid = 0;
  events = [];
  setAnalyticsSink((e) => events.push(e));
  appStateHandler = null;
  (AppState.addEventListener as jest.Mock).mockImplementation((_type: string, cb: (s: string) => void) => {
    appStateHandler = cb;
    return { remove: () => (appStateHandler = null) };
  });
  useSettings.getState().reset();
  useSettings.getState().setPrompter({ countdownSec: 0, mode: 'timed' });
  useAccess.setState({ access: FREE_ACCESS, usage: { voiceFollowSessionsUsed: 0 }, loaded: true });
  useSpeakingRate.getState().reset();
});

afterEach(() => {
  mockDims = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function openRecord(mode?: 'timed' | 'voice' | 'manual') {
  const s = await mockRepos.scripts.create({ title: 'T', body: SCRIPT });
  mockParams.id = s.id;
  if (mode) mockParams.mode = mode;
  const Record = require('../record/[id]').default;
  await renderScreen(<Record />);
  await screen.findByTestId('prompter');
  return s;
}

const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const recordButton = () => screen.getByTestId('record-button');
const recorder = () => mockCam.recorders[mockCam.recorders.length - 1]!;

async function startTake() {
  await press('record-button');
  await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
}

async function stopTakeAndSave() {
  await press('record-button');
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  return mockRouter.replace.mock.calls[0]![0] as string;
}

// ---------------------------------------------------------------------------

describe('Record: permission gate', () => {
  // App Review 5.1.1(iv): the button before a system permission prompt is neutral, never "Allow".
  it.each([
    ['en', /allow|enable|grant/i],
    ['he', /אישור|אשרו|אפשרו|הרשא/],
    ['es', /permitir|autorizar|activar/i],
    ['pt', /permitir|autorizar|ativar/i],
    ['fr', /autoriser|activer/i],
    ['de', /erlauben|zulassen|aktivieren/i],
    ['ar', /سماح|تفعيل/],
  ])('labels the button before the system prompt "Continue", not "Allow" (%s)', async (lang, allow) => {
    setLanguage(lang);
    try {
      mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: false, canRequest: true } };
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      const button = within(screen.getByTestId('record-permission-allow'));
      expect(button.getByText(t('common.continue'))).toBeTruthy();
      expect(button.queryByText(allow)).toBeNull();
    } finally {
      setLanguage('en');
    }
  });

  it('requests the camera, then the microphone, then shows the camera', async () => {
    mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: false, canRequest: true } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.getByText('Camera and microphone')).toBeTruthy();
    expect(screen.queryByTestId('camera')).toBeNull();
    await press('record-permission-allow');
    expect(mockCam.requests).toEqual(['camera', 'mic']);
    expect(await screen.findByTestId('camera')).toBeTruthy();
  });

  it('sends the user to Settings when a permission is blocked', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    mockCam.perms = { camera: { has: true, canRequest: true }, mic: { has: false, canRequest: false } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.getByText('Open Settings')).toBeTruthy();
    await press('record-permission-allow');
    expect(openSettings).toHaveBeenCalled();
    expect(mockCam.requests).toEqual([]);
  });

  // VisionCamera on Android guesses "blocked" from shouldShowRequestPermissionRationale after a denial
  // or a dismissed dialog, and caches it. After "Ask every time" in Settings, or a dismissed first
  // dialog on Android 11+, the OS would still show the dialog: ask first, Settings only if still denied.
  describe('Android, a permission reported as blocked', () => {
    let openSettings: jest.SpyInstance;
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
      openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
      openSettings.mockClear();
    });

    it('asks again before Settings, and the gate clears when the request grants', async () => {
      mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: true, canRequest: false } };
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      expect(screen.getByText('Open Settings')).toBeTruthy();
      await press('record-permission-allow');
      expect(mockCam.requests).toEqual(['camera']);
      expect(await screen.findByTestId('camera')).toBeTruthy();
      expect(openSettings).not.toHaveBeenCalled();
    });

    it('requests the camera, then the microphone, when both are reported blocked', async () => {
      mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: false, canRequest: false } };
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      expect(mockCam.requests).toEqual(['camera', 'mic']);
      expect(await screen.findByTestId('camera')).toBeTruthy();
      expect(openSettings).not.toHaveBeenCalled();
    });

    it('opens Settings only after the request is still denied', async () => {
      mockCam.perms = { camera: { has: true, canRequest: false }, mic: { has: false, canRequest: false } };
      mockCam.grantOnRequest.mic = false;
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(mockCam.requests).toEqual(['mic']);
      expect(screen.queryByTestId('camera')).toBeNull();
    });

    it('still opens Settings when the request itself throws', async () => {
      mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: true, canRequest: false } };
      mockCam.throwOnRequest = true;
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(mockCam.requests).toEqual(['camera']);
    });

    it('does not ask for the microphone when the camera is still denied: Settings instead', async () => {
      mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: false, canRequest: false } };
      mockCam.grantOnRequest.camera = false;
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(mockCam.requests).toEqual(['camera']);
    });
  });

  // iOS: a denial is final until the user changes it in Settings, so the button goes straight there.
  it('iOS, blocked: opens Settings directly without a request', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    openSettings.mockClear();
    mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: true, canRequest: false } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    await press('record-permission-allow');
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(mockCam.requests).toEqual([]);
  });

  it('asks in-app for a camera never requested when the mic was already granted (real hook: granted ⇒ canRequest false)', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    openSettings.mockClear();
    mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: true, canRequest: false } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.queryByText('Open Settings')).toBeNull();
    await press('record-permission-allow');
    expect(openSettings).not.toHaveBeenCalled();
    expect(mockCam.requests).toEqual(['camera']);
  });

  // App Review 5.1.1(iv): no way around the system prompt from the screen that explains it.
  it('iOS, not asked yet: only Continue; Back comes after the request or when it is blocked', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: false, canRequest: true } };
    mockCam.grantOnRequest.camera = false;
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.getByTestId('record-permission-allow')).toBeTruthy();
    expect(screen.queryByTestId('record-permission-back')).toBeNull();
    await press('record-permission-allow');
    expect(mockCam.requests).toEqual(['camera']);
    expect(await screen.findByTestId('record-permission-back')).toBeTruthy();
  });

  it('Android, not asked yet: Back is there, as before', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: false, canRequest: true } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.getByTestId('record-permission-back')).toBeTruthy();
  });

  // The gate is always black (ink950), but a ghost Back took the theme's primaryText: in Light that is
  // violet600, 3.41:1 on black for 15 pt text (needs 4.5:1).
  it.each(['light', 'dark'] as const)('Back is readable on the black gate in %s appearance', async (appearance) => {
    useSettings.getState().set({ appearance });
    mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: false, canRequest: false } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    const back = screen.getByTestId('record-permission-back');
    const label = within(back).getByText('Back');
    const fg = (StyleSheet.flatten(label.props.style) as TextStyle).color as string;
    // What the label sits on: the nearest opaque fill (its own button, or the gate behind it).
    let bg: string | undefined;
    for (let el: typeof label | null = label; el && !bg; el = el.parent) {
      const fill = (StyleSheet.flatten(el.props.style) as ViewStyle | undefined)?.backgroundColor;
      if (typeof fill === 'string' && fill !== 'transparent') bg = fill;
    }
    expect(bg).toBeDefined();
    expect(contrastRatio(fg, bg!)).toBeGreaterThanOrEqual(AA.text);
  });
});

describe('Record: script not found', () => {
  it('a deleted script (stale link) shows not-found and Back, not the camera under a blank prompter', async () => {
    mockParams.id = 'deleted-script';
    await renderScreen(<RecordWithScript />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
    expect(screen.queryByTestId('camera')).toBeNull();
    expect(screen.queryByTestId('record-button')).toBeNull();
    await press('record-not-found-back');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('a failed script read shows not-found and Back, and logs it', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: SCRIPT });
    mockParams.id = s.id;
    jest.spyOn(mockRepos.scripts, 'get').mockRejectedValueOnce(new Error('SQLITE_IOERR'));
    await renderScreen(<RecordWithScript />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
    expect(screen.queryByTestId('camera')).toBeNull();
    expect(screen.getByTestId('record-not-found-back')).toBeTruthy();
    const { diagnosticsLog } = require('../../services/diagnosticsLog');
    expect(diagnosticsLog.entries().at(-1)).toMatchObject({ source: 'storage', code: 'record_script_load_failed', message: 'SQLITE_IOERR' });
  });
});

describe('Record: script loading when the id changes on the open screen', () => {
  /** Re-renders the mounted screen with the new id (useLocalSearchParams reads mockParams). */
  const changeId = (id: string) =>
    act(() => {
      mockParams.id = id;
      useSettings.getState().setCamera({ safeZoneGuide: !useSettings.getState().camera.safeZoneGuide });
    });

  it('a valid id after a stale one shows its script, not "not found"', async () => {
    const s = await mockRepos.scripts.create({ title: 'B', body: SCRIPT });
    mockParams.id = 'deleted-script';
    await renderScreen(<RecordWithScript />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();

    await changeId(s.id);
    expect(await screen.findByTestId('prompter')).toBeTruthy();
    expect(mockPrompter.props).toMatchObject({ script: SCRIPT });
    expect(screen.queryByText('This item no longer exists.')).toBeNull();
  });

  it('never shows the previous script while the new one loads, and a take records under the new id', async () => {
    await openRecord();
    const b = await mockRepos.scripts.create({ title: 'B', body: 'The second script.' });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const get = mockRepos.scripts.get.bind(mockRepos.scripts);
    jest.spyOn(mockRepos.scripts, 'get').mockImplementationOnce(async (id) => {
      await gate;
      return get(id);
    });

    await changeId(b.id);
    // Loading: no prompter with the old text, and Record does not start a take.
    expect(screen.queryByTestId('prompter')).toBeNull();
    await press('record-button');
    expect(mockCam.recorders).toHaveLength(0);

    await act(async () => release());
    await screen.findByTestId('prompter');
    expect(mockPrompter.props).toMatchObject({ script: 'The second script.' });
    await startTake();
    await stopTakeAndSave();
    expect((await mockRepos.recordings.list())[0]).toMatchObject({ scriptId: b.id });
  });
});

describe('Record: a screen covers Record while the take is saved (deep link)', () => {
  it('replaces Record\'s own route with the take, not the screen on top', async () => {
    await openRecord();
    await startTake();
    mockFocused.value = false;
    await press('record-button');
    await waitFor(() => expect(mockNavigation.dispatch).toHaveBeenCalledTimes(1));
    const rows = await mockRepos.recordings.list();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({
      type: 'REPLACE',
      payload: { name: 'take/[id]', params: { id: rows[0]!.id } },
      source: 'record-route',
      target: 'root-stack',
    });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe('Record: status bar', () => {
  // The screen is always black (camera, permission gate, not-found), but the root layout's status bar
  // follows the app theme: in Light appearance its dark icons (clock, battery) vanished on black.
  const barStyles = () => screen.queryAllByTestId('status-bar').map((n) => n.props.barStyle as string | undefined);

  beforeEach(() => useSettings.getState().set({ appearance: 'light' }));

  it('asks for light status bar icons on the camera in Light appearance', async () => {
    await openRecord();
    expect(barStyles()).toEqual(['light']);
  });

  it('keeps light icons on the black permission gate', async () => {
    mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: false, canRequest: true } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.getByText('Camera and microphone')).toBeTruthy();
    expect(barStyles()).toEqual(['light']);
  });

  it('keeps light icons on the black not-found screen', async () => {
    mockParams.id = 'deleted-script';
    await renderScreen(<RecordWithScript />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
    expect(barStyles()).toEqual(['light']);
  });

  it('gives the status bar back while another screen (the paywall) is on top', async () => {
    await openRecord();
    expect(barStyles()).toEqual(['light']);
    mockFocused.value = false;
    // useIsFocused re-renders on blur; here any re-render of the screen picks up the new value.
    await act(() => useSettings.getState().setCamera({ safeZoneGuide: !useSettings.getState().camera.safeZoneGuide }));
    expect(barStyles()).toEqual([]);
  });
});

/** Renders the screen without awaiting the prompter (the gate has no prompter). */
function RecordWithScript() {
  const Record = require('../record/[id]').default;
  return <Record />;
}

describe('Record: accessibility', () => {
  it('every control has a role and a name: ready, during the countdown and while recording', async () => {
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord();
    expect(unnamedControls()).toEqual([]);
    await press('record-button');
    expect(unnamedControls()).toEqual([]);
    for (let i = 0; i < 3; i++) await advance(1000);
    await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
    expect(unnamedControls()).toEqual([]);
    await stopTakeAndSave();
  });
});

// B87: the core-task screen. Android reads live regions; iOS ignores them, so `useAnnounce` speaks
// the same status there. These tests pin both halves so a refactor cannot silently drop either.
describe('Record: labels, roles and live regions (B87)', () => {
  let announced: jest.SpyInstance;
  beforeEach(() => {
    announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The React Native jest preset already makes this a mock, so spyOn returns it with earlier calls.
    announced.mockClear();
  });
  const spoken = () => announced.mock.calls.map((c) => c[0] as string);

  it('names every control on the ready screen and says what the record button does', async () => {
    await openRecord('timed');
    expect(recordButton().props.accessibilityRole).toBe('button');
    expect(recordButton().props.accessibilityLabel).toBe('Start recording');
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false, busy: false });
    for (const [id, label] of [
      ['record-close', 'Close camera'],
      ['record-flip', 'Flip camera'],
      ['record-text-smaller', 'Smaller text'],
      ['record-text-larger', 'Larger text'],
    ] as const) {
      expect(screen.getByTestId(id).props).toMatchObject({ accessibilityRole: 'button', accessibilityLabel: label });
    }
    for (const label of ['Scroll slower', 'Scroll faster', 'Start scrolling', 'Scroll back to the start']) {
      expect(screen.getByLabelText(label).props.accessibilityRole).toBe('button');
    }
    // The bare speed number is read with its unit.
    expect(screen.getByLabelText('150 words/min')).toHaveTextContent('150');
    // Nothing is announced before the creator does anything.
    expect(announced).not.toHaveBeenCalled();
  });

  it('the countdown is a modal, assertive "cancel" button; iOS also hears each number', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord('timed');
    await press('record-button');
    const countdown = screen.getByTestId('record-countdown');
    expect(countdown.props).toMatchObject({
      accessibilityRole: 'button',
      accessibilityLabel: '3, Tap to cancel',
      accessibilityLiveRegion: 'assertive',
      accessibilityViewIsModal: true,
    });
    await waitFor(() => expect(spoken()).toContain('3'));
    await advance(1000);
    expect(screen.getByTestId('record-countdown').props.accessibilityLabel).toBe('2, Tap to cancel');
    await waitFor(() => expect(spoken()).toContain('2'));
    await press('record-countdown');
  });

  it('Android relies on the live region for the countdown: no extra announcement', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord('timed');
    await press('record-button');
    expect(screen.getByTestId('record-countdown').props.accessibilityLiveRegion).toBe('assertive');
    await advance(1000);
    expect(spoken()).not.toContain('3');
    expect(spoken()).not.toContain('2');
    await press('record-countdown');
  });

  it.each(['ios', 'android'] as const)('%s: the start of a take is announced; the ticking timer is labelled but not a live region', async (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    await openRecord('timed');
    await startTake();
    await waitFor(() => expect(spoken()).toContain('Recording'));
    const timer = screen.getByTestId('record-timer');
    expect(timer.props.accessible).toBe(true);
    expect(timer.props.accessibilityLabel).toBe('Recording 0:00');
    expect(timer.props.accessibilityLiveRegion).toBeUndefined();
    await advance(2600);
    expect(screen.getByTestId('record-timer').props.accessibilityLabel).toBe('Recording 0:02');
    // The timer is not re-announced as it ticks.
    expect(spoken().filter((m) => m === 'Recording')).toHaveLength(1);
    expect(recordButton().props.accessibilityLabel).toBe('Stop recording');
    await stopTakeAndSave();
  });

  it('iOS: stopping announces "stopped, saving"; the saving text is a polite live region', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('timed');
    await startTake();
    mockCam.autoFinish = false;
    await press('record-button');
    const finalizing = screen.getByTestId('record-finalizing');
    expect(finalizing.props.accessibilityLiveRegion).toBe('polite');
    expect(recordButton().props.accessibilityState).toMatchObject({ busy: true });
    await waitFor(() => expect(spoken()).toContain('Recording stopped. Saving your take…'));
    await act(async () => recorder().finish());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  it('iOS Voice Follow: the status is a polite live region and each change is announced', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    const listening = await screen.findByText('Listening');
    expect(listening.props.accessibilityLiveRegion).toBe('polite');
    await waitFor(() => expect(spoken()).toContain('Listening'));
    await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: 'hello and welcome to the channel' }] }));
    expect((await screen.findByText('Following')).props.accessibilityLiveRegion).toBe('polite');
    await waitFor(() => expect(spoken()).toContain('Following'));
    await act(async () => mockSpeech.emit('error', { error: 'interrupted', message: 'offline' }));
    const msg = 'Voice Follow stopped for this take. Scroll by hand to keep going.';
    expect((await screen.findByText(msg)).props.accessibilityLiveRegion).toBe('polite');
    await waitFor(() => expect(spoken()).toContain(msg));
    expect(unnamedControls()).toEqual([]);
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  it('Android Voice Follow: the status stays a live region, with no duplicate announcement', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    expect((await screen.findByText('Listening')).props.accessibilityLiveRegion).toBe('polite');
    expect(spoken()).not.toContain('Listening');
    // Lost sound mid-take is urgent: an assertive live region.
    await act(async () => mockSpeech.emit('error', { error: 'network', message: 'offline' }));
    const banner = await screen.findByTestId('record-vf-audio-stopped');
    expect(within(banner).getByText(/sound is no longer being recorded/).props.accessibilityLiveRegion).toBe('assertive');
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  it('a failed take is an assertive live region, announced on iOS, with a named Retry button', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('timed');
    await startTake();
    mockFs.clear(); // nothing reached the disk
    await act(async () => recorder().fail());
    const msg = 'Recording stopped unexpectedly. Check Takes, then record again.';
    const text = await screen.findByText(msg);
    expect(text.props.accessibilityLiveRegion).toBe('assertive');
    await waitFor(() => expect(spoken()).toContain(msg));
    const notice = screen.getByTestId('record-notice');
    expect(within(notice).getByLabelText('Try again').props.accessibilityRole).toBe('button');
    expect(unnamedControls()).toEqual([]);
  });

  // Timed speed: screen readers read the current speed as the buttons' value (on focus and after a
  // tap) and hear when a limit is reached, with no spoken announcement that would go into the take.
  describe('timed speed buttons', () => {
    const slower = () => screen.getByLabelText('Scroll slower');
    const faster = () => screen.getByLabelText('Scroll faster');

    it.each(['ios', 'android'] as const)('%s: both buttons carry the current speed as their value and it follows a tap', async (os) => {
      jest.replaceProperty(Platform, 'OS', os);
      useSettings.getState().setPrompter({ wpm: 150, countdownSec: 0 });
      await openRecord('timed');
      expect(slower().props.accessibilityValue).toMatchObject({ text: '150 words/min' });
      expect(faster().props.accessibilityValue).toMatchObject({ text: '150 words/min' });
      await fireEvent.press(faster());
      expect(faster().props.accessibilityValue).toMatchObject({ text: '160 words/min' });
      expect(slower().props.accessibilityValue).toMatchObject({ text: '160 words/min' });
      await fireEvent.press(slower());
      await fireEvent.press(slower());
      expect(slower().props.accessibilityValue).toMatchObject({ text: '140 words/min' });
      // During a take too, still without speaking anything into the recording.
      await startTake();
      announced.mockClear();
      await fireEvent.press(faster());
      expect(faster().props.accessibilityValue).toMatchObject({ text: '150 words/min' });
      expect(announced).not.toHaveBeenCalled();
      await stopTakeAndSave();
    });

    it('Slower is disabled at the minimum speed and Faster at the maximum', async () => {
      useSettings.getState().setPrompter({ wpm: 70, countdownSec: 0 });
      await openRecord('timed');
      expect(slower().props.accessibilityState).toMatchObject({ disabled: false });
      await fireEvent.press(slower());
      expect(screen.getByTestId('record-wpm')).toHaveTextContent('60');
      expect(slower().props.accessibilityState).toMatchObject({ disabled: true });
      expect(slower()).toBeDisabled();
      expect(faster().props.accessibilityState).toMatchObject({ disabled: false });
      expect(faster()).toBeEnabled();
      await fireEvent.press(faster());
      expect(slower().props.accessibilityState).toMatchObject({ disabled: false });
      expect(announced).not.toHaveBeenCalled();
    });

    it('Faster is disabled at the maximum speed', async () => {
      useSettings.getState().setPrompter({ wpm: 250, countdownSec: 0 });
      await openRecord('timed');
      expect(faster().props.accessibilityState).toMatchObject({ disabled: false });
      await fireEvent.press(faster());
      expect(screen.getByTestId('record-wpm')).toHaveTextContent('260');
      expect(faster().props.accessibilityState).toMatchObject({ disabled: true });
      expect(faster()).toBeDisabled();
      expect(slower()).toBeEnabled();
      expect(faster().props.accessibilityValue).toMatchObject({ text: '260 words/min' });
      expect(announced).not.toHaveBeenCalled();
    });
  });
});

// B86 (audit check 7): the record controls at Android 200 % (font_scale 2.0), iOS AX5 (about 3.12)
// and in landscape (844 x 390). Jest has no layout engine, so these pin what keeps the controls
// reachable: icon buttons have a fixed size (icons never scale), every text stops at MAX_FONT_SCALE,
// landscape moves the controls to a trailing column whose fixed-size content fits the window
// height, and every control is still there, named and enabled. Screenshots stay a device / CI check.
describe('Record: large text and landscape (B86)', () => {
  const { StyleSheet } = jest.requireActual('react-native');
  const { MAX_FONT_SCALE, touchTarget } = jest.requireActual('../../theme/tokens');
  type Host = { type: unknown; props: Record<string, unknown>; parent: Host | null; children: (Host | string)[] };
  const CONTROLS = ['record-close', 'record-flip', 'record-text-smaller', 'record-text-larger', 'record-button'];
  const LABELLED = ['Scroll slower', 'Scroll faster', 'Start scrolling', 'Scroll back to the start'];

  const appTexts = () =>
    (screen.root as unknown as { queryAll(p: (n: Host) => boolean): Host[] }).queryAll(
      // The prompter stand-in is skipped: the real script text never scales (Teleprompter tests).
      (n) => n.type === 'Text' && n.props.testID !== 'prompter' && !(typeof n.children[0] === 'string' && n.children[0].startsWith('icon:')),
    );
  const uncappedTexts = () =>
    appTexts()
      .filter((n) => !(typeof n.props.maxFontSizeMultiplier === 'number' && n.props.maxFontSizeMultiplier <= MAX_FONT_SCALE))
      .map((n) => n.children.join(''));
  const flat = (el: { props: Record<string, unknown> }) => StyleSheet.flatten(el.props.style) ?? {};
  /** The record controls container: the record button's host parent. */
  const controlsBox = () => (recordButton() as unknown as Host).parent!;

  it.each([
    ['Android 200 % (font_scale 2.0)', { width: 390, height: 844, scale: 3, fontScale: 2 }],
    ['iOS AX5 (about 3.12)', { width: 390, height: 844, scale: 3, fontScale: 3.12 }],
    ['landscape (844 x 390)', { width: 844, height: 390, scale: 3, fontScale: 1 }],
    ['landscape at 200 %', { width: 844, height: 390, scale: 3, fontScale: 2 }],
  ])('at %s every control is there, named and enabled, and no text grows past the cap', async (_name, dims) => {
    mockDims = dims;
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord('timed');
    for (const id of CONTROLS) expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ disabled: false });
    for (const label of LABELLED) expect(screen.getByLabelText(label).props.accessibilityState).toMatchObject({ disabled: false });
    // Icon buttons keep the 48 pt target at any text size.
    for (const id of ['record-close', 'record-flip', 'record-text-larger']) {
      expect(flat(screen.getByTestId(id))).toMatchObject({ width: touchTarget, height: touchTarget });
    }
    expect(unnamedControls()).toEqual([]);
    expect(uncappedTexts()).toEqual([]);
    // During the countdown (its 120 pt number does not scale at all) and while recording.
    await press('record-button');
    expect(uncappedTexts()).toEqual([]);
    expect(screen.getByText('3').props.maxFontSizeMultiplier).toBe(1);
    for (let i = 0; i < 3; i++) await advance(1000);
    await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
    expect(uncappedTexts()).toEqual([]);
    expect(screen.getByTestId('record-close').props.accessibilityState).toMatchObject({ disabled: false });
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false });
    await stopTakeAndSave();
  });

  it('in landscape the controls move to a trailing column that fits the window height', async () => {
    mockDims = { width: 844, height: 390, scale: 3, fontScale: 2 };
    await openRecord('timed');
    const box = controlsBox();
    const col = flat(box);
    expect(col.flexDirection ?? 'column').toBe('column');
    expect(col.width).toBeGreaterThan(0);
    // Fixed-size content of the column: two rows of icon buttons around the record button.
    const record = flat(recordButton());
    const fixed = (record.height as number) + 2 * touchTarget + 2 * ((col.paddingVertical as number) ?? 0);
    // At least 100 pt to spare in a 390 pt window, before safe-area insets.
    expect(fixed).toBeLessThanOrEqual(390 - 100);
    // The overlay lays out in a row (prompter, then controls), not stacked under the prompter.
    const overlay = box.parent!;
    expect(flat(overlay).flexDirection).toBe('row');
    // The footnote moves into the prompter column, so it never pushes the controls down.
    expect(insideOf(screen.getByTestId('record-footnote') as unknown as Host, box)).toBe(false);
  });

  /* The fixed 120 + 82 + 120 pt row plus 24 pt padding did not fit 360 / 375 pt phones: the speed
     group overflowed under the record button (a later sibling), so taps on "+" stopped the take.
     Jest has no layout, so check the styles that guarantee it: flexible side slots, a record button
     that never shrinks, and side groups (estimated by the layout helper) that fit the slot left. */
  it.each([
    ['timed', 320, 1],
    ['timed', 360, 1],
    ['timed', 360, 1.8],
    ['timed', 375, 1.3],
    ['timed', 360, 3.12],
    ['manual', 360, 1.8],
    ['voice', 320, 1.8],
  ] as const)('in portrait (%s) the controls row fits a %d pt window at font scale %d without covering the record button', async (mode, width, fontScale) => {
    const { RECORD_BUTTON_SIZE, WPM_CAPTION_MAX_SCALE, recordControlsLayout, sideGroupWidth } =
      jest.requireActual('../../features/recording/controlsLayout');
    mockDims = { width, height: 780, scale: 3, fontScale };
    await openRecord(mode);
    const box = controlsBox();
    const row = flat(box);
    expect(row.flexDirection).toBe('row');
    const record = flat(recordButton());
    expect(record.width).toBe(RECORD_BUTTON_SIZE);
    expect(record.flexShrink).toBe(0);
    const sides = box.children.filter((c): c is Host => typeof c !== 'string' && c !== (recordButton() as unknown as Host));
    expect(sides).toHaveLength(2);
    for (const side of sides) {
      const s = flat(side);
      // Equal flexible slots, no fixed width that could overflow the row.
      expect(s.width).toBeUndefined();
      expect(s.flex).toBe(1);
      expect(s.minWidth).toBe(0);
    }
    const pad = (row.paddingHorizontal as number) ?? 0;
    const gap = (row.gap as number) ?? 0;
    const slot = (width - 2 * pad - 2 * gap - (record.width as number)) / 2;
    const layout = recordControlsLayout({ width, fontScale, landscape: false });
    expect(slot).toBeCloseTo(layout.slotWidth);
    const right = mode === 'timed' ? 'playback' : 'restart';
    expect(sideGroupWidth(right, layout)).toBeLessThanOrEqual(slot);
    if (mode === 'timed') {
      expect(sideGroupWidth('speed', layout)).toBeLessThanOrEqual(slot);
      const caption = screen.getByTestId('record-wpm');
      expect(caption.props.maxFontSizeMultiplier).toBeLessThanOrEqual(WPM_CAPTION_MAX_SCALE);
      // The render follows the helper: stacked (value above - +) when the row would not fit.
      expect(flat(screen.getByTestId('record-speed')).flexDirection ?? 'column').toBe(layout.stackWpm ? 'column' : 'row');
      // Speed buttons keep their names and 48 pt targets.
      for (const label of ['Scroll slower', 'Scroll faster']) {
        expect(flat(screen.getByLabelText(label))).toMatchObject({ width: touchTarget, height: touchTarget });
      }
    } else {
      expect(screen.queryByTestId('record-speed')).toBeNull();
    }
  });

  function insideOf(el: Host, ancestor: Host): boolean {
    for (let p: Host | null = el.parent; p; p = p.parent) if (p === ancestor) return true;
    return false;
  }
});

describe('Record: timed take', () => {
  it('counts down, records, stops, saves the take and opens it', async () => {
    useSettings.getState().setPrompter({ countdownSec: 3 });
    const s = await openRecord();
    // iOS: .mov, because movie fragments (written every 10 s) belong to the QuickTime format.
    expect(mockCam.outputOptions.at(-1)).toMatchObject({ enableAudio: true, fileType: 'mov' });

    await press('record-button');
    expect(screen.getByTestId('record-countdown')).toHaveTextContent('3', { exact: false });
    await advance(1000);
    expect(screen.getByTestId('record-countdown')).toHaveTextContent('2', { exact: false });
    await advance(1000);
    expect(screen.getByTestId('record-countdown')).toHaveTextContent('1', { exact: false });
    expect(mockCam.recorders).toHaveLength(0);
    await advance(1000);
    await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
    expect(screen.queryByTestId('record-countdown')).toBeNull();
    expect(mockPrompter.props?.playing).toBe(true); // timed scrolling starts with the take
    expect(recorder().filePath).toBe('/docs/recordings/take_uuid1.mov');

    await advance(2600);
    expect(screen.getByTestId('record-timer')).toHaveTextContent('0:02', { exact: false });

    const route = await stopTakeAndSave();
    const rows = await mockRepos.recordings.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ scriptId: s.id, fileName: 'take_uuid1.mov', status: 'ready' });
    expect(rows[0]!.durationMs).toBeGreaterThanOrEqual(2600);
    expect(route).toBe(`/take/${rows[0]!.id}`);

    expect(events.map((e) => e.name)).toEqual(['recording_started', 'recording_completed']);
    expect(events[1]).toMatchObject({ mode: 'timed', durationSec: 3 });
    // Analytics never carry script content or file names.
    const payload = JSON.stringify(events);
    expect(payload).not.toMatch(/Hello|welcome|take_uuid|docs/);
  });

  it('cancels the countdown when tapped', async () => {
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord();
    await press('record-button');
    await press('record-countdown');
    expect(screen.queryByTestId('record-countdown')).toBeNull();
    await advance(5000);
    expect(mockCam.recorders).toHaveLength(0);
  });

  it('leaving during the countdown cancels it and records nothing (it used to start the take anyway)', async () => {
    const { Alert, BackHandler } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert');
    alert.mockClear();
    // The Close button is covered by the countdown; Android's Back key is the way out here.
    const backHandlers: (() => boolean)[] = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_e: string, h: () => boolean) => {
      backHandlers.push(h);
      return { remove: () => {} };
    }) as never);
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord();
    await press('record-button');
    await act(async () => {
      backHandlers.at(-1)!();
    });
    spy.mockRestore();
    expect(alert).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await advance(5000);
    expect(mockCam.recorders).toHaveLength(0);
  });

  it('ignores a double-tap on Stop: one stop, one saved take', async () => {
    await openRecord();
    await startTake();
    mockCam.autoFinish = false;
    await press('record-button');
    await press('record-button');
    expect(recorder().stopCalls).toBe(1);
    expect(screen.getByTestId('record-finalizing')).toBeTruthy();
    await act(async () => recorder().finish());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    expect(await mockRepos.recordings.list()).toHaveLength(1);
  });

  it('a double-tap on Record starts one take and the second tap stops it', async () => {
    await openRecord();
    await press('record-button');
    await press('record-button');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    expect(mockCam.recorders).toHaveLength(1);
    expect(recorder().stopCalls).toBe(1);
    expect(await mockRepos.recordings.list()).toHaveLength(1);
  });

  it('Stop right after the take started, with nothing recorded (Android no valid data), returns quietly to ready', async () => {
    await openRecord();
    await startTake();
    expect(mockPrompter.props?.playing).toBe(true);
    mockCam.autoFinish = false;
    await press('record-button');
    expect(recorder().stopCalls).toBe(1);
    mockFs.clear(); // CameraX wrote no file
    await act(async () => recorder().fail(new Error('No valid data recorded')));
    await waitFor(() => expect(recordButton().props.accessibilityState).toMatchObject({ busy: false }));
    expect(screen.queryByTestId('record-notice')).toBeNull();
    expect(screen.queryByText('Recording stopped unexpectedly. Check Takes, then record again.')).toBeNull();
    expect(screen.queryByTestId('record-timer')).toBeNull();
    expect(mockPrompter.props?.playing).toBe(false);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(await mockRepos.recordings.list()).toHaveLength(0);
    expect(events.map((e) => e.name)).toEqual(['recording_started']);
    // Record works again.
    mockCam.autoFinish = true;
    await startTake();
    expect(mockCam.recorders).toHaveLength(2);
  });

  it('Stop while the recorder is still starting is queued and the take is saved', async () => {
    let release!: () => void;
    mockCam.startGate = new Promise<void>((r) => (release = r));
    await openRecord();
    await press('record-button');
    await waitFor(() => expect(mockCam.recorders).toHaveLength(1));
    expect(recordButton().props.accessibilityState).toMatchObject({ busy: true });
    await press('record-button'); // status 'starting' → stop is queued
    expect(recorder().stopCalls).toBe(0);
    await act(async () => release());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    expect(recorder().stopCalls).toBe(1);
    expect(await mockRepos.recordings.list()).toHaveLength(1);
  });
});

describe('Record: Voice Follow (iOS)', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
  });

  it('follows the speaker, resyncs on tap, survives a recognizer error and uses a free trial take', async () => {
    await openRecord('voice');
    expect(mockCam.outputOptions.at(-1)).toMatchObject({ enableAudio: true });
    expect(mockPrompter.props?.followCharOffset).toBe(0);

    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    expect(mockSpeech.start.mock.calls[0]![0]).toMatchObject({ lang: 'en-US', recordingOptions: undefined });
    expect(await screen.findByText('Listening')).toBeTruthy();
    // F6: nothing is used yet; the free take is used when the take is saved.
    await advance(300);
    expect(await mockRepos.kv.get(USAGE_VF_KEY, 0)).toBe(0);

    await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: 'hello and welcome to the channel today' }] }));
    expect(await screen.findByText('Following')).toBeTruthy();
    const followed = mockPrompter.props!.followCharOffset!;
    expect(followed).toBeGreaterThan(SCRIPT.indexOf('channel'));
    expect(mockPrompter.props!.highlightCharOffset).toBe(followed);

    // Tap a line: the prompter jumps and Voice Follow resyncs to that position.
    const target = SCRIPT.indexOf('cameras');
    await act(async () => mockPrompter.props!.onTapChar(target));
    expect(mockPrompter.handle.jumpToChar).toHaveBeenCalledWith(target);
    // Voice Follow resyncs to just before the tapped word (it has not been read yet).
    await waitFor(() => expect(mockPrompter.props!.followCharOffset).toBeLessThanOrEqual(target));
    expect(mockPrompter.props!.followCharOffset).toBeGreaterThan(SCRIPT.lastIndexOf(' ', target - 2));

    // Recognizer failure that outlasts the retries: message shown, recording continues.
    for (let i = 0; i <= 10 && !screen.queryByText('Voice Follow stopped for this take. Scroll by hand to keep going.'); i++) {
      await act(async () => mockSpeech.emit('error', { error: 'network', message: 'offline' }));
    }
    expect(await screen.findByText('Voice Follow stopped for this take. Scroll by hand to keep going.')).toBeTruthy();
    expect(screen.getByTestId('record-timer')).toBeTruthy();
    expect(recorder().stopCalls).toBe(0);
    expect(events.some((e) => e.name === 'voice_follow_failed' && e.code === 'network')).toBe(true);

    await press('record-button');
    await advance(500); // Voice Follow stop waits for the last audio file
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/take\/uuid\d+$/)));
    expect(mockSpeech.stop).toHaveBeenCalled();
    expect(mockMedia.muxAudio).not.toHaveBeenCalled();
    expect(JSON.stringify(events)).not.toMatch(/welcome|channel|cameras/);
  });

  it('starts the take from a line tapped before recording', async () => {
    await openRecord('voice');
    const target = SCRIPT.indexOf('cameras');
    await act(async () => mockPrompter.props!.onTapChar(target));
    expect(mockPrompter.handle.jumpToChar).toHaveBeenCalledWith(target);
    await waitFor(() => expect(mockPrompter.props!.followCharOffset).toBeLessThanOrEqual(target));
    const before = mockPrompter.props!.followCharOffset!;
    expect(before).toBeGreaterThan(SCRIPT.lastIndexOf(' ', target - 2));

    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    // Starting the take keeps the chosen position; the prompter is not sent back to the top.
    expect(mockPrompter.handle.restart).not.toHaveBeenCalled();
    expect(mockPrompter.props!.followCharOffset).toBe(before);
    // Reading on from the tapped line follows from there, not from the script's first words.
    const after = SCRIPT.slice(target).split(/\s+/).slice(0, 5).join(' ');
    await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: after }] }));
    await waitFor(() => expect(mockPrompter.props!.followCharOffset).toBeGreaterThan(target + 10));
  });

  it('starts the take from a line dragged to before recording, and resyncs on a drag mid-take', async () => {
    await openRecord('voice');
    const target = SCRIPT.indexOf('cameras');
    // The drag ends with 'cameras' on the reading line: Voice Follow resyncs there like a tap.
    await act(async () => mockPrompter.props!.onUserScroll?.(target));
    await waitFor(() => expect(mockPrompter.props!.followCharOffset).toBeLessThanOrEqual(target));
    const before = mockPrompter.props!.followCharOffset!;
    expect(before).toBeGreaterThan(SCRIPT.lastIndexOf(' ', target - 2));
    // The drag already moved the text: no extra jump.
    expect(mockPrompter.handle.jumpToChar).not.toHaveBeenCalled();

    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    expect(mockPrompter.handle.restart).not.toHaveBeenCalled();
    expect(mockPrompter.props!.followCharOffset).toBe(before);
    const after = SCRIPT.slice(target).split(/\s+/).slice(0, 5).join(' ');
    await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: after }] }));
    await waitFor(() => expect(mockPrompter.props!.followCharOffset).toBeGreaterThan(target + 10));

    // Mid-take: dragging back to an earlier line is a manual override, as a tap is.
    const earlier = SCRIPT.indexOf('Today');
    await act(async () => mockPrompter.props!.onUserScroll?.(earlier));
    await waitFor(() => expect(mockPrompter.props!.followCharOffset).toBeLessThanOrEqual(earlier));
    expect(mockPrompter.props!.followCharOffset).toBeGreaterThan(SCRIPT.lastIndexOf(' ', earlier - 2));
  });

  describe('Bluetooth audio hint', () => {
    // iOS never records from the headset mic (see speechEngine), so the hint is Android only.
    it('is not shown on iOS', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      mockMedia.bluetooth = true;
      await openRecord('voice');
      await advance(2000);
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
      expect(mockMedia.bluetoothChecks).toBe(0);
    });

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
    });
    afterEach(() => {
      mockMedia.bluetooth = false;
    });

    it('shows a dismissible hint before a Voice Follow take when Bluetooth audio is connected', async () => {
      mockMedia.bluetooth = true;
      await openRecord('voice');
      expect(await screen.findByText(/Bluetooth headphones are connected/)).toBeTruthy();
      await press('record-bluetooth-hint-dismiss');
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
      // The take itself is unchanged.
      await startTake();
      await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    });

    it('hides the hint once the take starts', async () => {
      mockMedia.bluetooth = true;
      await openRecord('voice');
      expect(screen.getByTestId('record-bluetooth-hint')).toBeTruthy();
      await startTake();
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
    });

    it('rechecks when the app comes back', async () => {
      await openRecord('voice');
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
      mockMedia.bluetooth = true;
      await act(async () => appStateHandler?.('background'));
      await act(async () => appStateHandler?.('active'));
      expect(await screen.findByTestId('record-bluetooth-hint')).toBeTruthy();
    });

    it('is not shown outside Voice Follow', async () => {
      mockMedia.bluetooth = true;
      await openRecord('timed');
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
    });

    it('rechecks when the app returns from inactive (Control Center)', async () => {
      mockMedia.bluetooth = true;
      await openRecord('voice');
      expect(screen.getByTestId('record-bluetooth-hint')).toBeTruthy();
      // Disconnecting from Control Center only makes the app 'inactive', never 'background'.
      mockMedia.bluetooth = false;
      await act(async () => appStateHandler?.('inactive'));
      await act(async () => appStateHandler?.('active'));
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
    });

    it('drops the hint once the headphones disconnect while the screen is open', async () => {
      mockMedia.bluetooth = true;
      await openRecord('voice');
      expect(screen.getByTestId('record-bluetooth-hint')).toBeTruthy();
      mockMedia.bluetooth = false;
      await advance(2000);
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
    });

    it('shows the hint when headphones connect while the screen is open', async () => {
      await openRecord('voice');
      expect(screen.queryByTestId('record-bluetooth-hint')).toBeNull();
      mockMedia.bluetooth = true;
      await advance(2000);
      expect(screen.getByTestId('record-bluetooth-hint')).toBeTruthy();
    });

    it('does not poll during a take', async () => {
      await openRecord('voice');
      await startTake();
      const during = mockMedia.bluetoothChecks;
      await advance(10_000);
      expect(mockMedia.bluetoothChecks).toBe(during);
    });

    it('does not poll outside Voice Follow', async () => {
      await openRecord('timed');
      await advance(10_000);
      expect(mockMedia.bluetoothChecks).toBe(0);
    });

    it('stops polling when the screen unmounts', async () => {
      await openRecord('voice');
      await screen.unmount();
      const before = mockMedia.bluetoothChecks;
      // Nothing is mounted any more, so no act(): only timers left behind would run.
      jest.advanceTimersByTime(10_000);
      expect(mockMedia.bluetoothChecks).toBe(before);
    });
  });

  it('does not count trial takes for Pro users', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await advance(300);
    expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(0);
    expect(await mockRepos.kv.get(USAGE_VF_KEY, 0)).toBe(0);
  });

  describe('the free take is used when the take is saved (F6)', () => {
    const usedNow = () => mockRepos.kv.get(USAGE_VF_KEY, 0);
    async function stopAndSave() {
      await press('record-button');
      await advance(500);
      await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    }
    async function startFollowing() {
      await openRecord('voice');
      await startTake();
      await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
      await advance(300);
    }

    it('counts one take on save, on top of those used, and updates the remaining count', async () => {
      useAccess.setState({ usage: { voiceFollowSessionsUsed: 2 } });
      await mockRepos.kv.set(USAGE_VF_KEY, 2);
      await startFollowing();
      expect(await usedNow()).toBe(2);
      await stopAndSave();
      expect(await usedNow()).toBe(3);
      expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(3);
    });

    it('counts nothing when the take ends with nothing saved', async () => {
      await startFollowing();
      mockFs.clear();
      await act(async () => recorder().fail());
      await advance(500);
      expect(await usedNow()).toBe(0);
      expect(await mockRepos.kv.keys('usage.voiceFollowPending.')).toEqual([]);
    });

    it('a failed save counts nothing; recovery at the next launch counts it once', async () => {
      jest.spyOn(mockRepos.recordings, 'add').mockRejectedValueOnce(new Error('SQLITE_FULL'));
      await startFollowing();
      await press('record-button');
      await advance(500);
      expect(await usedNow()).toBe(0);
      expect(await mockRepos.kv.keys('usage.voiceFollowPending.')).toHaveLength(1);
      const fileName = recorder().filePath.split('/').pop()!;
      await mockRepos.recordings.add({ scriptId: null, fileName, durationMs: 1000, width: 1080, height: 1920, status: 'recovered' });
      const { countSavedVoiceFollowTakes } = require('../../features/monetization/voiceFollowUsage');
      expect(await countSavedVoiceFollowTakes(mockRepos)).toBe(1);
      expect(await countSavedVoiceFollowTakes(mockRepos)).toBeNull();
      expect(await usedNow()).toBe(1);
    });

    it('a recognizer that failed before hearing anything does not count the saved take', async () => {
      await startFollowing();
      await act(async () => mockSpeech.emit('error', { error: 'language-not-supported', message: 'no model' }));
      await advance(300);
      await stopAndSave();
      expect(await usedNow()).toBe(0);
      expect(await mockRepos.kv.keys('usage.voiceFollowPending.')).toEqual([]);
    });

    it('a failure after the recognizer heard words still counts the saved take', async () => {
      await startFollowing();
      await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: 'hello and welcome' }] }));
      await act(async () => mockSpeech.emit('error', { error: 'interrupted', message: 'offline' }));
      await stopAndSave();
      expect(await usedNow()).toBe(1);
    });

    it('Pro takes are never counted', async () => {
      useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' }, usage: { voiceFollowSessionsUsed: 2 } });
      await mockRepos.kv.set(USAGE_VF_KEY, 2);
      await startFollowing();
      await stopAndSave();
      expect(await usedNow()).toBe(2);
      expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(2);
    });
  });

  // F5: a saved or deep-linked Voice Follow mode must not sell where Voice Follow cannot run.
  it('records with Timed, never the paywall, where Voice Follow cannot run and the trial is used up', async () => {
    jest.spyOn(require('../../services/deviceSupport').support, 'voiceFollow').mockReturnValue({ ok: false, reason: 'os_too_old' });
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openRecord('voice');
    await startTake();
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(events.filter((e) => e.name === 'voice_follow_gate_hit')).toEqual([]);
    expect(mockSpeech.start).not.toHaveBeenCalled();
  });

  // TRIAL-02: the Timed fallback holds for this screen, even when the recognizer comes back.
  describe('a recognizer that recovers after the Timed fallback', () => {
    let recognizer: { ok: true } | { ok: false; reason: 'no_speech_recognition' };
    const recover = () => (recognizer = { ok: true });
    beforeEach(() => {
      recognizer = { ok: false, reason: 'no_speech_recognition' };
      jest.spyOn(require('../../services/deviceSupport').support, 'voiceFollow').mockImplementation(() => recognizer);
      useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    });
    const expectTimedTake = () => {
      expect(mockPrompter.props).toMatchObject({ mode: 'timed', playing: true, followCharOffset: null });
      expect(mockSpeech.start).not.toHaveBeenCalled();
      expect(events.find((e) => e.name === 'recording_started')).toMatchObject({ mode: 'timed' });
    };

    it('during the countdown: the take stays Timed and uses no free take', async () => {
      useSettings.getState().setPrompter({ countdownSec: 3 });
      await openRecord('voice');
      await press('record-button');
      recover();
      for (let i = 0; i < 3; i++) await advance(1000);
      await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
      expectTimedTake();
      await stopTakeAndSave();
      expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(LIMITS.freeVoiceFollowSessions);
    });

    it('during the take: Timed keeps scrolling and Voice Follow never starts', async () => {
      await openRecord('voice');
      await startTake();
      recover();
      await advance(1500);
      expectTimedTake();
      expect(mockCam.outputOptions.at(-1)).toMatchObject({ enableAudio: true });
    });

    it('before Record: stays Timed, with no paywall', async () => {
      await openRecord('voice');
      recover();
      await act(async () => useSettings.getState().setPrompter({ fontSize: 40 })); // any re-render
      await startTake();
      expectTimedTake();
      expect(mockRouter.push).not.toHaveBeenCalled();
    });

    it('a purchase before Record still allows Voice Follow', async () => {
      await openRecord('voice');
      recover();
      await act(async () => useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } }));
      expect(mockPrompter.props?.mode).toBe('voice');
      await startTake();
      await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    });

    it('a purchase applies once a cancelled countdown is back to ready', async () => {
      useSettings.getState().setPrompter({ countdownSec: 3 });
      await openRecord('voice');
      await press('record-button');
      await act(async () => useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } }));
      expect(mockPrompter.props?.mode).toBe('timed');
      await press('record-countdown');
      expect(mockPrompter.props?.mode).toBe('voice');
    });

    it('a purchase during the countdown does not switch the mode of that take', async () => {
      useSettings.getState().setPrompter({ countdownSec: 3 });
      await openRecord('voice');
      await press('record-button');
      recover();
      await act(async () => useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } }));
      for (let i = 0; i < 3; i++) await advance(1000);
      await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
      expectTimedTake();
    });
  });

  it('opens the paywall when the free trial is used up', async () => {
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openRecord('voice');
    await press('record-button');
    expect(mockRouter.push).toHaveBeenCalledWith('/paywall?trigger=voiceFollow');
    expect(mockCam.recorders).toHaveLength(0);
  });

  it('opens one paywall for a double tap on Record when the free trial is used up', async () => {
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openRecord('voice');
    await act(async () => {
      press('record-button');
      press('record-button');
    });
    await advance(50);
    expect(mockRouter.push.mock.calls.filter(([p]) => String(p).startsWith('/paywall'))).toHaveLength(1);
    expect(mockCam.recorders).toHaveLength(0);
  });
});

describe('Record: Voice Follow without speech permission', () => {
  const VF_PERMISSION = 'Voice Follow needs speech recognition and microphone access. Allow them in Settings, or scroll by hand.';
  const VF_PERMISSION_ANDROID = 'Voice Follow needs microphone access. Allow it in Settings, or scroll by hand.';
  const VF_STOPPED = 'Voice Follow stopped for this take. Scroll by hand to keep going.';

  it('iOS, denied once (cannot ask again): says the permission is off and offers Settings, not the generic stop', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    // The preset's mock keeps an earlier test's calls: only this test's count.
    openSettings.mockClear();
    mockSpeech.perm = { granted: false, canAskAgain: false };
    await openRecord('voice');
    await startTake();
    expect(await screen.findByText(VF_PERMISSION)).toBeTruthy();
    expect(screen.queryByText(VF_STOPPED)).toBeNull();
    expect(mockSpeech.start).not.toHaveBeenCalled();
    // The take goes on with manual scrolling.
    expect(recorder().stopCalls).toBe(0);
    await press('record-vf-permission-settings');
    expect(openSettings).toHaveBeenCalled();
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  // Android's speech permission is RECORD_AUDIO alone ("Microphone" in Settings): no speech recognition setting to name.
  it('Android, denied once (cannot ask again): names only the microphone and offers Settings', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    // The preset's mock keeps an earlier test's calls: only this test's count.
    openSettings.mockClear();
    mockSpeech.perm = { granted: false, canAskAgain: false };
    await openRecord('voice');
    await startTake();
    expect(await screen.findByText(VF_PERMISSION_ANDROID)).toBeTruthy();
    expect(screen.queryByText(VF_PERMISSION)).toBeNull();
    expect(screen.queryByText(VF_STOPPED)).toBeNull();
    expect(mockSpeech.start).not.toHaveBeenCalled();
    expect(recorder().stopCalls).toBe(0);
    await press('record-vf-permission-settings');
    expect(openSettings).toHaveBeenCalled();
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  it('other recognizer errors keep the generic message and no Settings action', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await act(async () => mockSpeech.emit('error', { error: 'interrupted', message: 'offline' }));
    expect(await screen.findByText(VF_STOPPED)).toBeTruthy();
    expect(screen.queryByTestId('record-vf-permission-settings')).toBeNull();
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });
});

describe('Record: Voice Follow in a speech language the recognizer lacks', () => {
  const VF_LANGUAGE = 'Voice Follow can’t use this speech language on this device. Choose another in Settings > Speech language, or scroll by hand.';
  const VF_STOPPED = 'Voice Follow stopped for this take. Scroll by hand to keep going.';

  it('points to Settings > Speech language instead of the generic stop', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await act(async () => mockSpeech.emit('error', { error: 'language-not-supported', message: 'Locale he-US is not supported' }));
    expect(await screen.findByText(VF_LANGUAGE)).toBeTruthy();
    expect(screen.queryByText(VF_STOPPED)).toBeNull();
    // Not a permission problem: no system Settings action, and the take goes on with manual scrolling.
    expect(screen.queryByTestId('record-vf-permission-settings')).toBeNull();
    expect(recorder().stopCalls).toBe(0);
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });
});

describe('Record: Voice Follow when speech recognition is not allowed (iOS)', () => {
  const VF_SERVICE =
    'Voice Follow can’t use speech recognition on this device. Turn on Dictation in Settings and make sure Screen Time doesn’t restrict it, or scroll by hand.';
  const VF_STOPPED = 'Voice Follow stopped for this take. Scroll by hand to keep going.';

  // Siri/Dictation off or restricted by Screen Time, or on-device assets missing (iOS codes 201/102).
  it('says to turn on Dictation instead of the generic stop', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await act(async () => mockSpeech.emit('error', { error: 'service-not-allowed', message: 'Siri or Dictation is disabled.' }));
    expect(await screen.findByText(VF_SERVICE)).toBeTruthy();
    expect(screen.queryByText(VF_STOPPED)).toBeNull();
    expect(recorder().stopCalls).toBe(0);
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  // Android sends the same code for ERROR_INSUFFICIENT_PERMISSIONS, where Dictation does not apply.
  it('keeps the generic stop on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await act(async () => mockSpeech.emit('error', { error: 'service-not-allowed', message: 'Insufficient permissions' }));
    expect(await screen.findByText(VF_STOPPED)).toBeTruthy();
    expect(screen.queryByText(VF_SERVICE)).toBeNull();
  });
});

describe('Record: Voice Follow (Android)', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  it('records video only and muxes the recognizer audio at the right offsets', async () => {
    await openRecord('voice');
    expect(mockCam.outputOptions.at(-1)).toMatchObject({ enableAudio: false });

    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    expect(mockSpeech.start.mock.calls[0]![0]).toMatchObject({ recordingOptions: { persist: true } });
    const startedAt = Date.now();

    // Two recognizer sessions, each persisting a WAV file.
    await act(async () => {
      mockSpeech.emit('audiostart', { uri: 'file:///cache/a1.wav', timestamp: startedAt + 120 });
      mockSpeech.emit('audioend', { uri: 'file:///cache/a1.wav' });
      mockSpeech.emit('audiostart', { uri: 'file:///cache/a2.wav', timestamp: startedAt + 4000 });
    });
    await advance(5000);
    await press('record-button');
    await act(async () => mockSpeech.emit('audioend', { uri: 'file:///cache/a2.wav' })); // arrives after stop
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());

    expect(mockMedia.muxAudio).toHaveBeenCalledTimes(1);
    const [, video, segments, output] = mockMedia.muxAudio.mock.calls[0]!;
    expect(video).toBe('file:///docs/recordings/take_uuid1.mp4');
    expect(segments).toEqual([
      { uri: 'file:///cache/a1.wav', offsetMs: 120 },
      { uri: 'file:///cache/a2.wav', offsetMs: 4000 },
    ]);
    expect(output).toBe('file:///cache/scratch/take_uuid1_av.mp4');
    const rows = await mockRepos.recordings.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.fileName).toBe('take_uuid1_av.mp4');
    expect(mockRouter.replace).toHaveBeenCalledWith(`/take/${rows[0]!.id}`);
    // The muxed take replaced the video-only original.
    expect(mockFs.has('file:///docs/recordings/take_uuid1.mp4')).toBe(false);
    expect(mockFs.has('file:///docs/recordings/take_uuid1_av.mp4')).toBe(true);
  });
});

describe('Record: Voice Follow fails mid-take (Android, B82)', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  it('says at once that sound stopped, keeps recording, and flags the saved take', async () => {
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    const startedAt = Date.now();
    await act(async () => {
      mockSpeech.emit('audiostart', { uri: 'file:///cache/a1.wav', timestamp: startedAt + 100 });
      mockSpeech.emit('audioend', { uri: 'file:///cache/a1.wav' });
    });
    expect(screen.queryByTestId('record-vf-audio-stopped')).toBeNull();
    await act(async () => mockSpeech.emit('error', { error: 'network', message: 'offline' }));
    const banner = await screen.findByTestId('record-vf-audio-stopped');
    expect(banner).toHaveTextContent('Voice Follow stopped, and sound is no longer being recorded. Stop and record again to keep your voice.');
    // Non-destructive: the take goes on until the creator stops it.
    expect(screen.getByTestId('record-timer')).toBeTruthy();
    expect(recorder().stopCalls).toBe(0);
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringMatching(/notice=audio_partial/)));
  });
});

// B85: these texts sit on the live camera; a dark pill keeps them readable over a white scene too.
describe('Record: readable status texts over the camera (B85)', () => {
  const { StyleSheet } = jest.requireActual('react-native');
  const { contrastRatio, AA } = jest.requireActual('../../theme/contrast');

  /** The text's colour against its pill, with the pill over a pure white scene (the worst case). */
  function worstContrast(text: string, pillTestID: string) {
    const pill = screen.getByTestId(pillTestID);
    const bg = StyleSheet.flatten(pill.props.style).backgroundColor as string;
    const fg = StyleSheet.flatten(screen.getByText(text).props.style).color as string;
    expect(bg).toMatch(/^rgba\(0, ?0, ?0,/);
    return contrastRatio(fg, bg, '#FFFFFF');
  }

  it('puts the Voice Follow status, the footnote and the low-storage warning on a pill', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    mockDisk.free = 400 * 1024 * 1024;
    await openRecord('voice');
    expect(worstContrast('The script is visible to you only — it is not recorded.', 'record-footnote')).toBeGreaterThanOrEqual(AA.text);
    expect(screen.getByTestId('record-low-storage')).toBeTruthy();
    expect(worstContrast(screen.getByTestId('record-low-storage-text').props.children, 'record-low-storage')).toBeGreaterThanOrEqual(AA.text);
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    expect(worstContrast('Listening', 'record-vf-status')).toBeGreaterThanOrEqual(AA.text);
    // The amber error status too.
    await act(async () => mockSpeech.emit('error', { error: 'interrupted', message: 'offline' }));
    const msg = 'Voice Follow stopped for this take. Scroll by hand to keep going.';
    await screen.findByText(msg);
    expect(worstContrast(msg, 'record-vf-status')).toBeGreaterThanOrEqual(AA.text);
    await stopTakeAndSave();
  });
});

describe('Record: small UX fixes (B99)', () => {
  it.each([
    [{ camera: true, mic: false }, 'Microphone', 'Camfident needs the microphone to record your voice. Recordings are stored on your phone.'],
    [{ camera: false, mic: true }, 'Camera', 'Camfident needs the camera to record your video. Recordings are stored on your phone.'],
    [{ camera: false, mic: false }, 'Camera and microphone', 'Camfident needs the camera and microphone to record your video. Recordings are stored on your phone.'],
  ])('the permission screen names what is missing (%o)', async (granted, title, body) => {
    mockCam.perms = { camera: { has: granted.camera, canRequest: !granted.camera }, mic: { has: granted.mic, canRequest: !granted.mic } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(body)).toBeTruthy();
  });

  it('keeps a speed changed during a take for the next one', async () => {
    useSettings.getState().setPrompter({ wpm: 150, countdownSec: 0 });
    await openRecord('timed');
    await startTake();
    await fireEvent.press(screen.getByLabelText('Scroll faster'));
    await fireEvent.press(screen.getByLabelText('Scroll faster'));
    expect(useSettings.getState().prompter.wpm).toBe(150); // not written on every tap
    await stopTakeAndSave();
    expect(useSettings.getState().prompter.wpm).toBe(170);
  });

  it('keeps a speed changed before any take when leaving with Close', async () => {
    useSettings.getState().setPrompter({ wpm: 150, countdownSec: 0 });
    await openRecord('timed');
    await fireEvent.press(screen.getByLabelText('Scroll faster'));
    await fireEvent.press(screen.getByLabelText('Scroll faster'));
    await fireEvent.press(screen.getByTestId('record-close'));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(useSettings.getState().prompter.wpm).toBe(170);
  });

  it('keeps a speed changed before any take when the screen unmounts', async () => {
    useSettings.getState().setPrompter({ wpm: 150, countdownSec: 0 });
    await openRecord('timed');
    await fireEvent.press(screen.getByLabelText('Scroll slower'));
    screen.unmount();
    expect(useSettings.getState().prompter.wpm).toBe(140);
  });

  it('a teleprompter reset made over Record is not undone when Record closes, and the speed shows it', async () => {
    useSettings.getState().setPrompter({ wpm: 200, countdownSec: 0 });
    await openRecord('timed');
    expect(screen.getByTestId('record-wpm')).toHaveTextContent('200');
    // Settings opened over Record (a deep link) resets the teleprompter.
    await act(async () => useSettings.getState().setPrompter(DEFAULT_PROMPTER));
    expect(screen.getByTestId('record-wpm')).toHaveTextContent(String(DEFAULT_PROMPTER.wpm));
    await fireEvent.press(screen.getByTestId('record-close'));
    screen.unmount();
    expect(useSettings.getState().prompter.wpm).toBe(DEFAULT_PROMPTER.wpm);
  });

  it('a speed changed during a take that is still saving when Record unmounts is kept', async () => {
    useSettings.getState().setPrompter({ wpm: 150, countdownSec: 0 });
    await openRecord('timed');
    await startTake();
    await fireEvent.press(screen.getByLabelText('Scroll faster'));
    await act(async () => screen.unmount());
    expect(useSettings.getState().prompter.wpm).toBe(160);
  });

  it('keeps the flipped camera side for the next take (Retake and reopening Record)', async () => {
    expect(useSettings.getState().camera.position).toBe('front');
    await openRecord('timed');
    expect(screen.getByTestId('camera').props.device).toBe('front');
    await press('record-flip');
    expect(screen.getByTestId('camera').props.device).toBe('back');
    expect(useSettings.getState().camera).toMatchObject({ position: 'back', orientation: 'portrait', resolution: '1080p', fps: 30 });
    await screen.unmount();

    const Record = require('../record/[id]').default;
    await renderScreen(<Record />);
    await screen.findByTestId('prompter');
    expect(screen.getByTestId('camera').props.device).toBe('back');
    await press('record-flip');
    expect(screen.getByTestId('camera').props.device).toBe('front');
    expect(useSettings.getState().camera.position).toBe('front');
  });
});

describe('Record: the Quality setting picks the camera format (iOS resolution bias)', () => {
  // VisionCamera's <Camera> adds its own preview output before ours and appends one resolution
  // bias per output after the screen's constraints. On iOS the preview's "at least the screen"
  // bias then outranked the video's, so 720p recorded 1080p (and 1080p recorded 4K on a 13-inch
  // iPad Pro). The video's bias has to be the first constraint.
  it.each([
    ['720p', 30],
    ['1080p', 60],
  ] as const)('%s at %i fps: the video output resolution bias comes first, then the frame rate', async (resolution, fps) => {
    useSettings.getState().setCamera({ resolution, fps });
    await openRecord('timed');
    const camera = screen.getByTestId('camera');
    const outputs = camera.props.outputs as unknown[];
    const constraints = camera.props.constraints as Record<string, unknown>[];
    expect(outputs).toHaveLength(1);
    expect(constraints).toEqual([{ resolutionBias: outputs[0] }, { fps }]);
    expect(constraints[0]!.resolutionBias).toBe(outputs[0]);
    const size = resolution === '720p' ? { width: 720, height: 1280 } : { width: 1080, height: 1920 };
    expect(mockCam.outputOptions[mockCam.outputOptions.length - 1]).toMatchObject({ targetResolution: size });
  });

  it('keeps the same constraints array across re-renders (no camera reconfiguration)', async () => {
    await openRecord('timed');
    const before = screen.getByTestId('camera').props.constraints;
    await fireEvent.press(screen.getByLabelText('Scroll faster'));
    expect(screen.getByTestId('camera').props.constraints).toBe(before);
  });
});

// Android: nothing paused other apps' music or podcasts, so it played through a take and was recorded
// into it (Timed: the camera mic; Voice Follow: the recognizer's audio, which also heard it). The
// screen holds transient audio focus from the countdown to the end of the take. iOS is untouched:
// its recording audio session already interrupts other apps.
describe('Record: audio focus (Android)', () => {
  const requests = () => mockMedia.requestRecordingAudioFocus.mock.calls.length;
  const abandons = () => mockMedia.abandonRecordingAudioFocus.mock.calls.length;

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  it('asks for focus when a take starts and gives it back when the take stops', async () => {
    await openRecord('timed');
    expect(requests()).toBe(0);
    await startTake();
    expect(requests()).toBe(1);
    expect(abandons()).toBe(0);
    await advance(1500);
    await stopTakeAndSave();
    expect(abandons()).toBe(1);
    expect(requests()).toBe(1);
  });

  it('asks at the start of the countdown (other audio is quiet before recording) and gives it back on cancel', async () => {
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord('timed');
    await press('record-button');
    expect(screen.getByTestId('record-countdown')).toBeTruthy();
    expect(requests()).toBe(1);
    expect(mockCam.recorders).toHaveLength(0);
    await press('record-countdown');
    await waitFor(() => expect(abandons()).toBe(1));
    // One request for the whole countdown + take: the countdown running into the take does not ask again.
    await press('record-button');
    for (let i = 0; i < 3; i++) await advance(1000);
    await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
    expect(requests()).toBe(2);
    expect(abandons()).toBe(1);
    await stopTakeAndSave();
    expect(abandons()).toBe(2);
  });

  it('Voice Follow: holds focus while the recognizer records the take', async () => {
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    expect(requests()).toBe(1);
    expect(abandons()).toBe(0);
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(abandons()).toBe(1);
  });

  it('gives focus back when the take fails', async () => {
    await openRecord('timed');
    await startTake();
    mockFs.clear(); // nothing reached the disk
    await act(async () => recorder().fail());
    expect(await screen.findByTestId('record-notice')).toBeTruthy();
    expect(abandons()).toBe(1);
  });

  it('gives focus back when the app goes to the background', async () => {
    await openRecord('timed');
    await startTake();
    await act(async () => appStateHandler!('background'));
    expect(abandons()).toBe(1);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(abandons()).toBe(1);
  });

  it('gives focus back when the screen unmounts mid-take', async () => {
    mockCam.autoFinish = false;
    await openRecord('timed');
    await startTake();
    expect(abandons()).toBe(0);
    await act(async () => screen.unmount());
    expect(abandons()).toBe(1);
  });

  it('never asks for focus before a take', async () => {
    await openRecord('voice');
    await advance(5000);
    expect(requests()).toBe(0);
    expect(abandons()).toBe(0);
  });
});

describe('Record: audio focus is Android only', () => {
  it.each(['timed', 'voice'] as const)('iOS %s: never asks for or gives back Android audio focus', async (mode) => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord(mode);
    await press('record-button');
    for (let i = 0; i < 3; i++) await advance(1000);
    await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    screen.unmount();
    expect(mockMedia.requestRecordingAudioFocus).not.toHaveBeenCalled();
    expect(mockMedia.abandonRecordingAudioFocus).not.toHaveBeenCalled();
  });
});

describe('Record: failures and interruptions', () => {
  it('saves a partial file as a recovered take after a recorder error', async () => {
    await openRecord();
    await startTake();
    await advance(1500);
    await act(async () => recorder().fail());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    const rows = await mockRepos.recordings.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'recovered', fileName: 'take_uuid1.mov' });
    expect(mockRouter.replace).toHaveBeenCalledWith(`/take/${rows[0]!.id}?notice=interrupted`);
    expect(events.map((e) => e.name)).toContain('recording_failed');
  });

  it('shows a failure with Retry when the recorder fails before writing anything', async () => {
    await openRecord();
    await startTake();
    mockFs.clear(); // nothing reached the disk
    await act(async () => recorder().fail());
    expect(await screen.findByText('Recording stopped unexpectedly. Check Takes, then record again.')).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    // The timed prompter stops scrolling once the take has failed.
    expect(mockPrompter.props!.playing).toBe(false);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.queryByTestId('record-notice')).toBeNull());
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('stops and saves the take when the app goes to the background', async () => {
    await openRecord();
    await startTake();
    await advance(1000);
    await act(async () => appStateHandler!('background'));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(recorder().stopCalls).toBe(1);
    expect(mockCam.isActive.at(-1)).toBe(false);
    const rows = await mockRepos.recordings.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('ready');
    expect(mockRouter.replace).toHaveBeenCalledWith(`/take/${rows[0]!.id}?notice=interrupted`);
  });

  it('low-storage banner: counts minutes from the recorder limit, halved for Android Voice Follow (audio mux)', async () => {
    // 400 MiB free: 250 MiB limit (about 2 min); with the Android audio mux, half of it (about 1 min).
    mockDisk.free = 400 * 1024 * 1024;
    await openRecord();
    expect(screen.getByText('About 2 minutes of storage left')).toBeTruthy();
    screen.unmount();
    jest.replaceProperty(Platform, 'OS', 'android');
    await openRecord('voice');
    expect(screen.getByText('About 1 minute of storage left')).toBeTruthy();
  });

  it('low-storage banner: a take start() allows never says to free up space first', async () => {
    // 320 MiB with the Android audio mux: an 85 MiB limit, about 40 s. Recording is allowed.
    mockDisk.free = 320 * 1024 * 1024;
    jest.replaceProperty(Platform, 'OS', 'android');
    await openRecord('voice');
    expect(screen.getByText('About 1 minute of storage left')).toBeTruthy();
  });

  it('shows no low-storage banner when free space is unknown (start() allows the take)', async () => {
    mockDisk.free = Number.POSITIVE_INFINITY;
    await openRecord();
    expect(screen.queryByTestId('record-low-storage')).toBeNull();
  });

  // iPad Split View, Slide Over or Stage Manager with another app: AVCaptureSession stops the camera
  // with this reason until Camfident is the only app on screen again.
  const FULL_SCREEN = 'The camera works only while Camfident is full screen. Close the other app to record.';
  const INTERRUPTED = 'Recording was interrupted. Record again when you’re ready.';
  const interruptionStarted = (reason: string) =>
    act(async () => screen.getByTestId('camera', { includeHiddenElements: true }).props.onInterruptionStarted(reason));
  const interruptionEnded = () => act(async () => screen.getByTestId('camera', { includeHiddenElements: true }).props.onInterruptionEnded());

  it('clears the notice when the camera runs again, even if iOS never reports the end of the interruption', async () => {
    await openRecord();
    await interruptionStarted('video-device-not-available-with-multiple-foreground-apps');
    expect(screen.getByTestId('record-notice')).toBeTruthy();
    await act(async () => screen.getByTestId('camera', { includeHiddenElements: true }).props.onStarted());
    expect(screen.queryByTestId('record-notice')).toBeNull();
  });

  it('iPad multitasking with no take: says the camera needs full screen, not that a recording was interrupted', async () => {
    await openRecord();
    await interruptionStarted('video-device-not-available-with-multiple-foreground-apps');
    expect(screen.getByTestId('record-notice')).toBeTruthy();
    expect(screen.getByText(FULL_SCREEN)).toBeTruthy();
    expect(screen.queryByText(INTERRUPTED)).toBeNull();
    // Camfident is full screen again: the camera resumes and the notice goes away.
    await interruptionEnded();
    expect(screen.queryByTestId('record-notice')).toBeNull();
  });

  it('iPad multitasking: the record button is off until the camera is back, and a press starts nothing', async () => {
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord();
    await interruptionStarted('video-device-not-available-with-multiple-foreground-apps');
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: true });
    await press('record-button');
    expect(screen.queryByTestId('record-countdown')).toBeNull();
    await interruptionEnded();
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false });
    await press('record-button');
    expect(screen.getByTestId('record-countdown')).toBeTruthy();
  });

  it('iPad multitasking: a camera that starts again without an "ended" event turns the button back on', async () => {
    await openRecord();
    await interruptionStarted('video-device-not-available-with-multiple-foreground-apps');
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => screen.getByTestId('camera', { includeHiddenElements: true }).props.onStarted());
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('iPad multitasking during a take: stops and keeps the take, and says why the camera stopped', async () => {
    await openRecord();
    await startTake();
    await advance(1000);
    await interruptionStarted('video-device-not-available-with-multiple-foreground-apps');
    // The cause, with what to do about it; the review screen still says the take was interrupted.
    expect(screen.getByText(FULL_SCREEN)).toBeTruthy();
    expect(screen.queryByText(INTERRUPTED)).toBeNull();
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(recorder().stopCalls).toBe(1);
    const rows = await mockRepos.recordings.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('ready');
    expect(mockRouter.replace).toHaveBeenCalledWith(`/take/${rows[0]!.id}?notice=interrupted`);
  });

  it('another interruption with no take or countdown shows no "Recording was interrupted"', async () => {
    await openRecord();
    await interruptionStarted('video-device-in-use-by-another-client');
    expect(screen.queryByText(INTERRUPTED)).toBeNull();
    expect(screen.queryByTestId('record-notice')).toBeNull();
    await interruptionEnded();
    expect(screen.queryByTestId('record-notice')).toBeNull();
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('another interruption during a take stops and keeps it and says it was interrupted', async () => {
    await openRecord();
    await startTake();
    await advance(1000);
    await interruptionStarted('audio-device-in-use-by-another-client');
    expect(screen.getByText(INTERRUPTED)).toBeTruthy();
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(recorder().stopCalls).toBe(1);
    const rows = await mockRepos.recordings.list();
    expect(rows).toHaveLength(1);
    expect(mockRouter.replace).toHaveBeenCalledWith(`/take/${rows[0]!.id}?notice=interrupted`);
  });

  it('an interruption during the countdown cancels it and says the recording was interrupted', async () => {
    useSettings.getState().setPrompter({ countdownSec: 3 });
    await openRecord();
    await press('record-button');
    expect(screen.getByTestId('record-countdown')).toBeTruthy();
    await interruptionStarted('unknown');
    expect(screen.queryByTestId('record-countdown')).toBeNull();
    expect(screen.getByText(INTERRUPTED)).toBeTruthy();
    for (let i = 0; i < 4; i++) await advance(1000);
    expect(mockCam.recorders).toHaveLength(0);
    await interruptionEnded();
    expect(screen.queryByTestId('record-notice')).toBeNull();
  });

  it('keeps recording through an "inactive" app state (Control Center)', async () => {
    await openRecord();
    await startTake();
    await act(async () => appStateHandler!('inactive'));
    expect(recorder().stopCalls).toBe(0);
    expect(screen.getByTestId('record-timer')).toBeTruthy();
  });

  it('blocks a take when storage is low', async () => {
    mockDisk.free = 200 * 1024 * 1024;
    await openRecord();
    // The banner never promises minutes for a take that would be refused.
    expect(screen.queryByText(/minutes? of storage left/)).toBeNull();
    expect(screen.getByTestId('record-low-storage-text').props.children).toBe('Your device is almost out of storage. Free up space to record.');
    await press('record-button');
    expect(await screen.findByText('Your device is almost out of storage. Free up space to record.')).toBeTruthy();
    expect(mockCam.recorders).toHaveLength(0);
    expect(events).toEqual([expect.objectContaining({ name: 'recording_failed', code: 'low_storage' })]);
  });
});

describe('Record: learned speaking rate (timed)', () => {
  const timedTake = async (before?: () => Promise<void>) => {
    useSettings.getState().setPrompter({ countdownSec: 0 });
    await openRecord();
    if (before) await before();
    await startTake();
    await advance(12_000);
    await act(async () => mockPrompter.props!.onEnd?.());
    await stopTakeAndSave();
    return useSpeakingRate.getState().history.samples;
  };

  it('learns from a take read from the top to the end', async () => {
    expect(await timedTake()).toHaveLength(1);
  });

  it('does not learn when the prompter was already moved before the take', async () => {
    const samples = await timedTake(async () => {
      await fireEvent.press(screen.getByLabelText('Start scrolling'));
      await advance(500);
      await fireEvent.press(screen.getByLabelText('Pause scrolling'));
    });
    expect(samples).toHaveLength(0);
  });

  it('does not learn when Restart was pressed while the preview kept scrolling', async () => {
    const samples = await timedTake(async () => {
      await fireEvent.press(screen.getByLabelText('Start scrolling'));
      await advance(500);
      // Restart does not stop playback: the prompter scrolls from the top again until the take starts.
      await fireEvent.press(screen.getByLabelText('Scroll back to the start'));
      await advance(10_000);
      expect(mockPrompter.props!.playing).toBe(true);
    });
    expect(samples).toHaveLength(0);
  });

  it('learns again after Restart puts the prompter back at the top', async () => {
    const samples = await timedTake(async () => {
      await act(async () => mockPrompter.props!.onUserScroll?.());
      await fireEvent.press(screen.getByLabelText('Scroll back to the start'));
    });
    expect(samples).toHaveLength(1);
  });
});

describe('Record: learned speaking rate (Voice Follow)', () => {
  // 300 distinct made-up words (three syllables each), so every spoken word has one place in the script.
  const SYL = ['ba', 'ke', 'mi', 'lo', 'tu', 'ra', 'se', 'vi', 'no', 'du', 'pa', 'go', 'fe', 'zi', 'hu', 'ja', 'wo', 'ce', 'ny', 'qi'];
  const WORDS = Array.from({ length: 300 }, (_, i) => `${SYL[i % 20]}${SYL[Math.floor(i / 20) % 20]}${SYL[(i * 7 + 3) % 20]}`);
  // Ten words per line, as a creator's script would wrap.
  const BODY = Array.from({ length: 30 }, (_, l) => WORDS.slice(l * 10, l * 10 + 10).join(' ')).join('\n');
  const MS_PER_WORD = 400; // 150 wpm

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
  });

  async function openVoice() {
    const s = await mockRepos.scripts.create({ title: 'Pace', body: BODY });
    mockParams.id = s.id;
    mockParams.mode = 'voice';
    const Record = require('../record/[id]').default;
    await renderScreen(<Record />);
    await screen.findByTestId('prompter');
  }

  /** Reads words [from, to) at a steady pace, ten words per recognizer utterance. */
  async function read(from: number, to: number) {
    for (let i = from; i < to; i++) {
      await advance(MS_PER_WORD);
      const start = from + Math.floor((i - from) / 10) * 10;
      const isFinal = i === to - 1 || (i - from) % 10 === 9;
      await act(async () => mockSpeech.emit('result', { isFinal, results: [{ transcript: WORDS.slice(start, i + 1).join(' ') }] }));
    }
  }

  async function finishTake() {
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    const samples = useSpeakingRate.getState().history.samples;
    expect(samples).toHaveLength(1);
    return samples[0]!.wpm;
  }

  it('does not count a section skipped by the speaker (aligner jump) as spoken words', async () => {
    await openVoice();
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    await read(0, 100);
    await read(200, 300); // skipped a paragraph; Voice Follow jumps ahead
    expect(mockPrompter.props!.followCharOffset).toBeGreaterThan(BODY.indexOf(WORDS[290]!));
    // Within 10% of the real 150 wpm (test plan VF-05); counting the skipped words gave ~225.
    expect(Math.abs((await finishTake()) - 150)).toBeLessThanOrEqual(15);
  });

  it('does not count skipped words when the aligner jump and the next advance land in one render (B80)', async () => {
    await openVoice();
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    await read(0, 100);
    // Skipped a paragraph: reading on from word 200, the aligner jumps ahead on word 225. Here the
    // next word arrives before React renders, so the screen sees only the last snapshot (a plain advance).
    for (let i = 200; i < 300; i++) {
      await advance(MS_PER_WORD);
      const emit = (w: number) => {
        const start = 200 + Math.floor((w - 200) / 10) * 10;
        mockSpeech.emit('result', { isFinal: w === 299 || (w - 200) % 10 === 9, results: [{ transcript: WORDS.slice(start, w + 1).join(' ') }] });
      };
      if (i === 225) {
        await advance(MS_PER_WORD);
        await act(async () => {
          emit(225);
          emit(226);
        });
        i++;
      } else {
        await act(async () => emit(i));
      }
    }
    expect(mockPrompter.props!.followCharOffset).toBeGreaterThan(BODY.indexOf(WORDS[290]!));
    expect(Math.abs((await finishTake()) - 150)).toBeLessThanOrEqual(15);
  });

  it('does not count the pause before speech when the take starts from a tapped line', async () => {
    await openVoice();
    await act(async () => mockPrompter.props!.onTapChar(BODY.indexOf(WORDS[40]!)));
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    await advance(3000); // recognizer start-up and the speaker's lead-in
    await read(40, 100);
    // Counting from the take start gave ~133 wpm for a real 150.
    expect(Math.abs((await finishTake()) - 150)).toBeLessThanOrEqual(15);
  });
});

describe('Record: Bluetooth remote', () => {
  const key = (k: string, repeat = false) => act(async () => mockMedia.keyListeners.forEach((cb) => cb({ key: k, repeat })));

  it('nudges the script and toggles play; Enter does nothing unless opted in', async () => {
    await openRecord();
    expect(mockMedia.setRemoteKeysEnabled).toHaveBeenCalledWith(true);
    await key('PageDown');
    expect(mockPrompter.handle.nudgeLines).toHaveBeenLastCalledWith(3);
    await key('ArrowUp');
    expect(mockPrompter.handle.nudgeLines).toHaveBeenLastCalledWith(-3);
    expect(mockPrompter.props!.playing).toBe(false);
    await key('Space');
    expect(mockPrompter.props!.playing).toBe(true);
    await key('MediaPlayPause');
    expect(mockPrompter.props!.playing).toBe(false);
    await key('Enter');
    await advance(100);
    expect(mockCam.recorders).toHaveLength(0);
  });

  it('starts and stops a take from the remote when the setting is on', async () => {
    useSettings.getState().set({ remoteRecordToggle: true });
    await openRecord();
    await key('Enter');
    await waitFor(() => expect(screen.getByTestId('record-timer')).toBeTruthy());
    await key('Enter'); // bounce within the cooldown is ignored
    expect(recorder().stopCalls).toBe(0);
    await advance(1600);
    await key('Enter');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(await mockRepos.recordings.list()).toHaveLength(1);
  });

  it('does not listen while another screen (the paywall) is on top', async () => {
    mockFocused.value = false;
    await openRecord();
    expect(mockMedia.keyListeners.size).toBe(0);
  });

  it('does not listen when the remote is turned off', async () => {
    useSettings.getState().set({ remoteEnabled: false });
    await openRecord();
    expect(mockMedia.keyListeners.size).toBe(0);
    expect(mockMedia.setRemoteKeysEnabled).not.toHaveBeenCalled();
  });
});

describe('Record: safe-zone guide', () => {
  afterEach(() => useSettings.getState().setCamera({ safeZoneGuide: false, orientation: 'portrait' }));
  // The guide is hidden from screen readers (decorative), so queries must include hidden elements.
  const hidden = { includeHiddenElements: true };

  it('is off by default', async () => {
    await openRecord();
    expect(screen.queryByTestId('record-safe-zone', hidden)).toBeNull();
  });

  it('shades the app UI areas over the preview without blocking controls or the take', async () => {
    useSettings.getState().setCamera({ safeZoneGuide: true });
    await openRecord();
    const guide = screen.getByTestId('record-safe-zone', hidden);
    // Laid out LTR so the wide right band stays on the physical right in Hebrew and Arabic.
    expect(guide.props.style).toMatchObject({ pointerEvents: 'none', position: 'absolute', direction: 'ltr' });
    await act(async () => fireEvent(guide, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } } }));
    expect(screen.getByTestId('record-safe-zone-top', hidden)).toBeTruthy();
    expect(screen.getByTestId('record-safe-zone-bottom', hidden)).toBeTruthy();
    expect(screen.getByTestId('record-safe-zone-right', hidden)).toBeTruthy();
    await startTake();
    await stopTakeAndSave();
    expect(events.map((e) => e.name)).toEqual(['recording_started', 'recording_completed']);
  });

  it('is not shown for a landscape frame', async () => {
    useSettings.getState().setCamera({ safeZoneGuide: true, orientation: 'landscape' });
    await openRecord();
    expect(screen.queryByTestId('record-safe-zone', hidden)).toBeNull();
  });
});

// The recorded file follows the display / interface rotation (orientationSource 'interface'), not
// the shape of the app's window. In Android split-screen or iPad split view the window can be wider
// than tall on an upright device (and the reverse), so the rotate hint and the safe-zone guide go by
// the SCREEN, while the control layout still goes by the window.
describe('Record: rotate hint and safe-zone guide follow the screen, not the window (split-screen)', () => {
  const { Dimensions, StyleSheet } = jest.requireActual('react-native');
  const hidden = { includeHiddenElements: true };
  const size = (width: number, height: number) => ({ width, height, scale: 3, fontScale: 1 });

  function setScreen(screenSize: ReturnType<typeof size>, windowSize: ReturnType<typeof size>) {
    mockDims = windowSize;
    jest
      .spyOn(Dimensions, 'get')
      .mockImplementation(((dim: string) => (dim === 'screen' ? screenSize : windowSize)) as typeof Dimensions.get);
  }

  it('upright phone in a wide split-screen window, portrait setting: no rotate hint, safe-zone guide shown', async () => {
    setScreen(size(390, 844), size(844, 300));
    useSettings.getState().setCamera({ safeZoneGuide: true, orientation: 'portrait' });
    await openRecord('timed');
    expect(screen.queryByText('Hold your device upright for vertical video')).toBeNull();
    expect(screen.getByTestId('record-safe-zone', hidden)).toBeTruthy();
    // The controls still lay out for the wide window: a trailing column, not the bottom row.
    const box = (screen.getByTestId('record-button') as unknown as { parent: { props: { style: unknown } } }).parent;
    expect(StyleSheet.flatten(box.props.style)).toMatchObject({ width: 150 });
    expect(StyleSheet.flatten(box.props.style).flexDirection ?? 'column').toBe('column');
  });

  it('sideways phone in a tall split-screen window, portrait setting: rotate hint shown, no safe-zone guide', async () => {
    setScreen(size(844, 390), size(300, 390));
    useSettings.getState().setCamera({ safeZoneGuide: true, orientation: 'portrait' });
    await openRecord('timed');
    expect(screen.getByText('Hold your device upright for vertical video')).toBeTruthy();
    expect(screen.queryByTestId('record-safe-zone', hidden)).toBeNull();
  });

  it('landscape setting: the hint asks to turn sideways only when the screen is upright', async () => {
    setScreen(size(390, 844), size(844, 300));
    useSettings.getState().setCamera({ orientation: 'landscape' });
    await openRecord('timed');
    expect(screen.getByText('Turn your device sideways for landscape video')).toBeTruthy();
  });

  it('landscape setting on a sideways screen in a tall window: no rotate hint', async () => {
    setScreen(size(844, 390), size(300, 390));
    useSettings.getState().setCamera({ orientation: 'landscape' });
    await openRecord('timed');
    expect(screen.queryByText('Turn your device sideways for landscape video')).toBeNull();
  });
});

describe('Record: first-take tip', () => {
  afterEach(() => useFirstRun.getState().reset());

  it('shows a 4 s non-blocking hint on the first take without changing the take', async () => {
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    await openRecord();
    const tip = screen.getByTestId('record-first-take-tip');
    expect(tip.props.style).toMatchObject({ pointerEvents: 'none', position: 'absolute' });
    expect(screen.getByText('Look at the lens, read the highlighted line\nTap any line to start from there')).toBeTruthy();
    // Controls stay usable while the hint is up.
    await startTake();
    await advance(4000);
    expect(screen.queryByTestId('record-first-take-tip')).toBeNull();
    await stopTakeAndSave();
    expect(events.map((e) => e.name)).toEqual(['recording_started', 'recording_completed']);
  });

  it('is not shown once the first take exists', async () => {
    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
    await openRecord();
    expect(screen.queryByTestId('record-first-take-tip')).toBeNull();
  });
});

/* B97: record-screen funnel events, one per action, enum-only. */
describe('Record: funnel events', () => {
  const named = (n: string) => events.filter((e) => e.name === n).map(({ t: _t, ...rest }) => rest);

  it('reports each camera and microphone prompt answer once', async () => {
    mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: false, canRequest: true } };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    await renderScreen(<RecordWithScript />);
    await press('record-permission-allow');
    await screen.findByTestId('camera');
    expect(named('permission_result')).toEqual([
      { name: 'permission_result', permission: 'camera', granted: true },
      { name: 'permission_result', permission: 'microphone', granted: true },
    ]);
  });

  // Android asks even when VisionCamera's cached guess says blocked. A truly blocked permission then
  // answers denied with no dialog: no prompt was shown, so there is no prompt answer to report.
  describe('Android, a permission reported as blocked', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
      jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    });

    it('reports nothing when a truly blocked request answers denied without a dialog, on every tap', async () => {
      mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: true, canRequest: false } };
      mockCam.grantOnRequest.camera = false;
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      await press('record-permission-allow');
      expect(mockCam.requests).toEqual(['camera', 'camera']);
      expect(named('permission_result')).toEqual([]);
    });

    it('reports a grant after the stale block (a dialog was shown)', async () => {
      mockCam.perms = { camera: { has: false, canRequest: false }, mic: { has: true, canRequest: false } };
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      await screen.findByTestId('camera');
      expect(named('permission_result')).toEqual([{ name: 'permission_result', permission: 'camera', granted: true }]);
    });

    it('reports a refusal after the stale block when the denial leaves it requestable (a dialog was shown)', async () => {
      mockCam.perms = { camera: { has: true, canRequest: false }, mic: { has: false, canRequest: false } };
      mockCam.grantOnRequest.mic = false;
      mockCam.canRequestAfterDenial = true;
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      expect(named('permission_result')).toEqual([{ name: 'permission_result', permission: 'microphone', granted: false }]);
    });

    it('reports a refusal of a requestable permission, even when it becomes blocked', async () => {
      mockCam.perms = { camera: { has: false, canRequest: true }, mic: { has: true, canRequest: false } };
      mockCam.grantOnRequest.camera = false;
      mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
      await renderScreen(<RecordWithScript />);
      await press('record-permission-allow');
      expect(named('permission_result')).toEqual([{ name: 'permission_result', permission: 'camera', granted: false }]);
    });
  });

  it('a free Voice Follow take reports one trial take used and what is left', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    useAccess.setState({ usage: { voiceFollowSessionsUsed: 3 } });
    await mockRepos.kv.set(USAGE_VF_KEY, 3);
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await advance(300);
    expect(named('voice_follow_trial_used')).toEqual([]);
    await press('record-button');
    await advance(500);
    await waitFor(() => expect(named('voice_follow_trial_used')).toHaveLength(1));
    expect(named('voice_follow_trial_used')).toEqual([{ name: 'voice_follow_trial_used', remaining: LIMITS.freeVoiceFollowSessions - 4 }]);
  });

  it('a Pro Voice Follow take uses no trial take', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalled());
    await advance(300);
    expect(named('voice_follow_trial_used')).toEqual([]);
  });

  it('the used-up trial gate is reported once per tap, with the screen', async () => {
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openRecord('voice');
    await press('record-button');
    expect(named('voice_follow_gate_hit')).toEqual([{ name: 'voice_follow_gate_hit', screen: 'record' }]);
  });
});

/* B114: remaining time during a take (overlay only) and A- / A+ before a take. */
describe('Record: remaining time and text size (B114)', () => {
  // SCRIPT has 16 words.
  const remaining = () => screen.queryByTestId('record-remaining');

  it('Timed: counts down the time left at the scroll speed, hides it after a manual jump and restores it on Restart', async () => {
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    await openRecord('timed');
    expect(remaining()).toBeNull(); // not before the take
    await startTake();
    expect(remaining()).toHaveTextContent('0:16 left');
    await advance(4000);
    expect(remaining()).toHaveTextContent('0:12 left');

    // A drag leaves the position unknown: no guess.
    await act(async () => mockPrompter.props!.onUserScroll?.());
    await advance(1000);
    expect(remaining()).toBeNull();

    // Restart puts the prompter back at the top.
    await fireEvent.press(screen.getByLabelText('Scroll back to the start'));
    expect(remaining()).toHaveTextContent('0:16 left');

    await act(async () => mockPrompter.props!.onEnd?.());
    expect(remaining()).toHaveTextContent('0:00 left');
    await stopTakeAndSave();
  });

  /** The Timed prompter scrolled to the end of the script (it reports it and stays there). */
  const reachEnd = () =>
    act(async () => {
      mockPrompter.atEnd = true;
      mockPrompter.props!.onEnd?.();
    });

  it('Timed: a take started after the preview ran to the end starts from the top, with the time left', async () => {
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    await openRecord('timed');
    await fireEvent.press(screen.getByLabelText('Start scrolling'));
    await advance(2000);
    await reachEnd();
    expect(mockPrompter.props!.playing).toBe(false);
    await startTake();
    expect(mockPrompter.props!.playing).toBe(true);
    // Back at the top: a whole take is left, not 0:00 and not unknown.
    expect(remaining()).toHaveTextContent('0:16 left');
    await advance(4000);
    expect(remaining()).toHaveTextContent('0:12 left');
    expect(mockPrompter.props!.playing).toBe(true);
    // Read from the top to the end: the take teaches the speaking rate.
    await advance(12_000);
    await reachEnd();
    expect(remaining()).toHaveTextContent('0:00 left');
    await stopTakeAndSave();
    expect(useSpeakingRate.getState().history.samples).toHaveLength(1);
  });

  it('Timed: Play after the end of a take starts over from the top, like Restart', async () => {
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    await openRecord('timed');
    await startTake();
    await advance(2000);
    await reachEnd();
    expect(remaining()).toHaveTextContent('0:00 left');
    expect(mockPrompter.props!.playing).toBe(false);
    await fireEvent.press(screen.getByLabelText('Start scrolling'));
    expect(mockPrompter.props!.playing).toBe(true);
    expect(remaining()).toHaveTextContent('0:16 left');
    await advance(4000);
    expect(remaining()).toHaveTextContent('0:12 left');
    await stopTakeAndSave();
    // Read twice from the top: no speaking rate is learned from it (same as Restart mid-take).
    expect(useSpeakingRate.getState().history.samples).toHaveLength(0);
  });

  it('Timed: no estimate when the prompter was moved before the take', async () => {
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    await openRecord('timed');
    await act(async () => mockPrompter.props!.onUserScroll?.());
    await startTake();
    await advance(1000);
    expect(remaining()).toBeNull();
  });

  it('Timed: after a failed take and Retry, the next take continues from where the prompter stopped', async () => {
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    await openRecord('timed');
    await startTake();
    await advance(8000);
    expect(remaining()).toHaveTextContent('0:08 left');
    // The take stops but cannot be saved (finalize rejects): Retry is offered.
    jest.spyOn(mockRepos.recordings, 'add').mockRejectedValueOnce(new Error('SQLITE_FULL'));
    await press('record-button');
    expect(await screen.findByTestId('record-notice')).toBeTruthy();
    expect(mockPrompter.props!.playing).toBe(false);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.queryByTestId('record-notice')).toBeNull());
    // Retry does not move the prompter: it is still mid-script.
    expect(mockPrompter.handle.restart).not.toHaveBeenCalled();

    await startTake();
    expect(mockPrompter.props!.playing).toBe(true);
    await advance(1000);
    // Not a whole take from the top: no time-left guess.
    expect(remaining()).toBeNull();
    await advance(7000);
    await reachEnd();
    await stopTakeAndSave();
    // Half the script read in the time of the second take: no (inflated) pace is learned.
    expect(useSpeakingRate.getState().history.samples).toHaveLength(0);
  });

  it('Voice Follow: the words after the speaker at the default pace', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    expect(remaining()).toHaveTextContent('0:07 left'); // 16 words at 150 wpm
    await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: 'hello and welcome to the channel today' }] }));
    await waitFor(() => expect(remaining()).toHaveTextContent('0:04 left')); // 9 words left
    // Voice Follow stopped: the position is no longer known.
    await act(async () => mockSpeech.emit('error', { error: 'interrupted', message: 'offline' }));
    await waitFor(() => expect(remaining()).toBeNull());
  });

  it('Voice Follow: re-renders during a take do not recount the rest of the script', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const text = require('../../features/voice-follow/text');
    const countWords = jest.spyOn(text, 'countWords');
    await openRecord('voice');
    await startTake();
    await waitFor(() => expect(mockSpeech.start).toHaveBeenCalledTimes(1));
    expect(remaining()).toHaveTextContent('0:07 left');
    countWords.mockClear();
    // Timer ticks and cursor moves re-render the screen; the words left come from a per-script index.
    await advance(2000);
    await act(async () => mockSpeech.emit('result', { isFinal: false, results: [{ transcript: 'hello and welcome to the channel today' }] }));
    await waitFor(() => expect(remaining()).toHaveTextContent('0:04 left'));
    await advance(1000);
    expect(countWords).not.toHaveBeenCalled();
  });

  it('Manual: no estimate', async () => {
    await openRecord('manual');
    await startTake();
    await advance(1000);
    expect(remaining()).toBeNull();
  });

  it('the readout is an overlay above the camera preview, not part of the camera view', async () => {
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    await openRecord('timed');
    await startTake();
    expect(within(screen.getByTestId('camera')).queryByTestId('record-remaining')).toBeNull();
    expect(remaining()).toBeTruthy();
  });

  it('A- / A+ change the prompter text size before a take and are hidden during it', async () => {
    useSettings.getState().setPrompter({ fontSize: 30 });
    await openRecord('timed');
    await fireEvent.press(screen.getByLabelText('Larger text'));
    await fireEvent.press(screen.getByLabelText('Larger text'));
    expect(useSettings.getState().prompter.fontSize).toBe(34);
    expect(mockPrompter.props?.settings?.fontSize).toBe(34);
    await fireEvent.press(screen.getByLabelText('Smaller text'));
    expect(useSettings.getState().prompter.fontSize).toBe(32);

    await startTake();
    expect(screen.queryByLabelText('Larger text')).toBeNull();
    expect(screen.queryByLabelText('Smaller text')).toBeNull();
  });

  it('Hebrew (RTL): the readout and A- / A+ are translated', async () => {
    const { setLanguage } = require('../../localization/i18n');
    useSettings.getState().setPrompter({ wpm: 60, countdownSec: 0 });
    setLanguage('he');
    try {
      await openRecord('timed');
      expect(screen.getByLabelText('טקסט גדול יותר')).toBeTruthy();
      expect(screen.getByLabelText('טקסט קטן יותר')).toBeTruthy();
      await startTake();
      expect(remaining()).toHaveTextContent('נותרו 0:16');
      await advance(4000);
      expect(remaining()).toHaveTextContent('נותרו 0:12');
    } finally {
      setLanguage('en');
    }
  });

  it('A+ is disabled at the largest size and A- at the smallest', async () => {
    useSettings.getState().setPrompter({ fontSize: 64 });
    await openRecord('timed');
    expect(screen.getByLabelText('Larger text').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByLabelText('Smaller text').props.accessibilityState).toMatchObject({ disabled: false });
    await act(async () => useSettings.getState().setPrompter({ fontSize: 18 }));
    expect(screen.getByLabelText('Smaller text').props.accessibilityState).toMatchObject({ disabled: true });
  });
});

// The record button kept its enabled Start look and "Start recording" name while the take was being
// saved (and while preparing or after a camera failure), though taps did nothing then.
describe('Record: the record button shows when a press does something', () => {
  const opacity = () => (StyleSheet.flatten(recordButton().props.style as ViewStyle)?.opacity ?? 1) as number;

  it('ready: enabled, full opacity, named Start recording', async () => {
    await openRecord('timed');
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: false, busy: false });
    expect(recordButton().props.accessibilityLabel).toBe('Start recording');
    expect(opacity()).toBe(1);
  });

  it('stopping and finalizing (saving): disabled, dimmed, not named Start recording', async () => {
    await openRecord('timed');
    await startTake();
    // Hold the take in 'stopping' (the recorder has not finished), then in 'finalizing' (saving).
    mockCam.autoFinish = false;
    await press('record-button');
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(recordButton().props.accessibilityLabel).not.toBe('Start recording');
    expect(opacity()).toBeLessThan(1);

    let release!: () => void;
    const add = mockRepos.recordings.add.bind(mockRepos.recordings);
    jest.spyOn(mockRepos.recordings, 'add').mockImplementationOnce(async (...args: Parameters<typeof add>) => {
      await new Promise<void>((r) => (release = r));
      return add(...args);
    });
    await act(async () => recorder().finish());
    await waitFor(() => expect(release).toBeDefined());
    expect(screen.getByTestId('record-finalizing')).toBeTruthy();
    expect(recordButton().props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(recordButton().props.accessibilityLabel).not.toBe('Start recording');
    expect(opacity()).toBeLessThan(1);

    await act(async () => release());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    expect(await mockRepos.recordings.list()).toHaveLength(1);
  });
});

// A sideways phone in Android split-screen gets a window taller than wide, so the overlay used only
// top/bottom edges and Flip / Close sat under a side cutout or the navigation bar.
describe('Record: side safe-area insets in a tall window', () => {
  const { SafeAreaProvider } = jest.requireActual('react-native-safe-area-context/jest/mock').default;

  it('a 300 x 390 window with a 48 pt right inset pads the overlay right by 48 and lays the controls out in what is left', async () => {
    const controls = jest.requireActual('../../features/recording/controlsLayout');
    const layoutSpy = jest.spyOn(controls, 'recordControlsLayout');
    const insets = { top: 24, left: 0, right: 48, bottom: 0 };
    mockDims = { width: 300, height: 390, scale: 3, fontScale: 1 };
    mockParams.id = (await mockRepos.scripts.create({ title: 'T', body: SCRIPT })).id;
    const Record = require('../record/[id]').default;
    await renderScreen(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 300, height: 390 }, insets }}>
        <Record />
      </SafeAreaProvider>,
    );
    await screen.findByTestId('prompter');
    // The overlay is the controls box's parent. Jest has no native safe-area view, so read the
    // padding it applies: the inset of every edge it is asked to cover.
    const overlay = (recordButton() as unknown as { parent: { parent: { props: { edges: Record<string, string> } } } }).parent.parent;
    const pad = (edge: keyof typeof insets) => (overlay.props.edges[edge] === 'off' ? 0 : insets[edge]);
    expect(pad('right')).toBe(48);
    expect(pad('left')).toBe(0);
    expect(pad('top')).toBe(24);
    // The portrait controls row is sized for the width inside the insets.
    expect(layoutSpy).toHaveBeenLastCalledWith(expect.objectContaining({ width: 300 - 48, landscape: false }));
  });
});

describe('Record: the camera retry gets a new video output', () => {
  const camera = () => screen.getByTestId('camera');
  const output = () => (camera().props.outputs as unknown[])[0];

  it('never attaches one output to two camera sessions, and the next take records with the new one', async () => {
    await openRecord('timed');
    const first = output();
    await startTake();
    await stopTakeAndSave();
    // Renders, the take included, keep the same output.
    expect(mockCam.outputOptions).toHaveLength(1);
    expect(output()).toBe(first);
    expect(recorder().output).toBe(first);
  });

  it('after a camera error and Retry', async () => {
    await openRecord('timed');
    const first = output();
    await act(async () => camera().props.onError(new Error('session failed')));
    await press('record-camera-retry');

    const second = output();
    expect(second).not.toBe(first);
    expect(mockCam.outputOptions).toHaveLength(2);
    expect(mockCam.outputOptions[1]).toEqual(mockCam.outputOptions[0]);
    expect(camera().props.constraints[0]).toEqual({ resolutionBias: second });
    await startTake();
    expect(recorder().output).toBe(second);
  });
});

describe('Record: the audio session stays with the camera', () => {
  it('a take screen opened over Record does not switch it to playback', async () => {
    const audio = require('expo-audio') as typeof import('expo-audio');
    const setMode = jest.spyOn(audio, 'setAudioModeAsync');
    const { preparePlaybackAudio } = require('../../services/playbackAudio') as typeof import('../../services/playbackAudio');
    await openRecord('timed');
    await startTake();

    preparePlaybackAudio();
    expect(setMode).not.toHaveBeenCalled();

    await screen.unmount();
    preparePlaybackAudio();
    expect(setMode).toHaveBeenCalledTimes(1);
    setMode.mockRestore();
  });
});
