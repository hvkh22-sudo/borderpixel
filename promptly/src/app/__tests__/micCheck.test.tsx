/**
 * @jest-environment node
 */
/* Mic check on the setup screen, with expo-audio and expo-file-system mocked. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();
const mockParams: Record<string, string> = {};
const mockCalls: string[] = [];
const mockAudio = {
  granted: true,
  /** False once the user denied the mic for good (the OS no longer shows the prompt). */
  canAskAgain: true,
  /**
   * What a request answers when it differs from the cached read: Android caches "blocked" and only a
   * request refreshes it, so getRecordingPermissionsAsync can report a stale block.
   */
  requestAnswer: null as { granted: boolean; canAskAgain: boolean } | null,
  requests: 0,
  metering: [] as number[],
  input: { name: 'iPhone Microphone', type: 'MicrophoneBuiltIn', uid: 'built-in' },
  /** When set, prepareToRecordAsync waits for it. */
  prepareGate: null as Promise<void> | null,
};

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('../../features/recording/micCheck', () => ({
  ...jest.requireActual('../../features/recording/micCheck'),
  MIC_CHECK_DURATION_MS: 200,
  MIC_CHECK_POLL_MS: 10,
}));
jest.mock('expo-file-system', () => ({
  File: class MockFile {
    mockUri: string;
    constructor(mockUri: string) {
      this.mockUri = mockUri;
    }
    get exists() {
      return true;
    }
    delete() {
      mockCalls.push(`delete:${this.mockUri}`);
    }
  },
}));
jest.mock('expo-audio', () => {
  const recorder = {
    id: 'rec',
    uri: null as string | null,
    isRecording: false,
    prepareToRecordAsync: async () => {
      mockCalls.push('prepare');
      if (mockAudio.prepareGate) await mockAudio.prepareGate;
      recorder.uri = 'file:///cache/mic-check.m4a';
    },
    record: () => {
      mockCalls.push('record');
      recorder.isRecording = true;
    },
    stop: async () => {
      mockCalls.push('stop');
      recorder.isRecording = false;
    },
    getStatus: () => ({ metering: recorder.isRecording ? (mockAudio.metering.shift() ?? mockAudio.metering[0]) : undefined }),
    getCurrentInput: async () => mockAudio.input,
  };
  return {
    RecordingPresets: { LOW_QUALITY: {} },
    useAudioRecorder: () => recorder,
    requestRecordingPermissionsAsync: async () => {
      mockAudio.requests += 1;
      return mockAudio.requestAnswer ?? { granted: mockAudio.granted, canAskAgain: mockAudio.canAskAgain };
    },
    getRecordingPermissionsAsync: async () => ({ granted: mockAudio.granted, canAskAgain: mockAudio.canAskAgain }),
    setAudioModeAsync: async (m: { allowsRecording?: boolean }) => mockCalls.push(`mode:${m.allowsRecording}`),
    setIsAudioActiveAsync: async (a: boolean) => mockCalls.push(`active:${a}`),
  };
});

const steady = (db: number) => Array.from({ length: 200 }, () => db);

async function openMicCheck() {
  const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
  mockParams.id = s.id;
  const Prepare = require('../prepare/[id]').default;
  const view = await renderScreen(<Prepare />);
  await fireEvent.press(await screen.findByLabelText('Mic check'));
  await fireEvent.press(screen.getByLabelText('Start mic check'));
  return Object.assign(s.id, { view }) as string & { view: typeof view };
}

beforeEach(async () => {
  mockRepos = await createRepos();
  mockPush.mockClear();
  mockCalls.length = 0;
  mockAudio.granted = true;
  mockAudio.canAskAgain = true;
  mockAudio.requestAnswer = null;
  mockAudio.requests = 0;
  mockAudio.prepareGate = null;
  mockAudio.input = { name: 'iPhone Microphone', type: 'MicrophoneBuiltIn', uid: 'built-in' };
  useSettings.getState().hydrate({ onboardingDone: true });
});

describe('Mic check', () => {
  it('records, shows a verdict, deletes the clip and releases the session before the camera opens', async () => {
    mockAudio.metering = steady(-18);
    const id = await openMicCheck();
    expect(await screen.findByText('Sounds good', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Input: iPhone Microphone')).toBeTruthy();
    expect(screen.getByText(/^Tip: Bluetooth earbud mics/)).toBeTruthy();
    expect(mockCalls).toEqual([
      'active:true',
      'mode:true',
      'prepare',
      'record',
      'stop',
      'delete:file:///cache/mic-check.m4a',
      'mode:false',
      'active:false',
    ]);

    await fireEvent.press(screen.getByLabelText('Done'));
    expect(screen.getByText('Good')).toBeTruthy(); // last result on the setup row
    await fireEvent.press(screen.getByLabelText('Open camera'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/record/${id}?mode=timed`));
  });

  it('asks for speech recognition before the camera opens in Voice Follow mode, not during the take', async () => {
    const speech = jest.requireMock('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const order: string[] = [];
    const getPerm = speech.getPermissionsAsync;
    speech.getPermissionsAsync = () => Promise.resolve({ granted: false, canAskAgain: true });
    speech.requestPermissionsAsync = () => (order.push('speech'), Promise.resolve({ granted: true }));
    mockPush.mockImplementation(() => order.push('push'));
    try {
      useSettings.setState((st) => ({ prompter: { ...st.prompter, mode: 'voice' } }));
      const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
      mockParams.id = s.id;
      const Prepare = require('../prepare/[id]').default;
      await renderScreen(<Prepare />);
      await fireEvent.press(await screen.findByLabelText('Open camera'));
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/record/${s.id}?mode=voice`));
      expect(order).toEqual(['speech', 'push']);
    } finally {
      speech.getPermissionsAsync = getPerm;
      delete speech.requestPermissionsAsync;
      mockPush.mockReset();
      useSettings.setState((st) => ({ prompter: { ...st.prompter, mode: 'timed' } }));
    }
  });

  it('a deleted script shows a not-found state instead of an empty prompter with a working Start', async () => {
    mockParams.id = 'gone';
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
    expect(screen.queryByLabelText('Open camera')).toBeNull();
  });

  it('an empty script sends the user to write it instead of recording under an empty prompter', async () => {
    const s = await mockRepos.scripts.create({ title: 'Untitled', body: '   ' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText('Add some text to your script first.')).toBeTruthy();
    expect(screen.queryByLabelText('Open camera')).toBeNull();
  });

  it('opens one record screen for a double tap on Open camera', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    const open = await screen.findByLabelText('Open camera');
    await act(async () => {
      fireEvent.press(open);
      fireEvent.press(open);
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('warns about Bluetooth earbud mics and reports silence', async () => {
    mockAudio.metering = steady(-160);
    mockAudio.input = { name: 'AirPods Pro', type: 'BluetoothHFP', uid: 'bt' };
    await openMicCheck();
    expect(await screen.findByText('No sound detected', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Input: AirPods Pro')).toBeTruthy();
    expect(screen.getByText(/^You’re using a Bluetooth mic/)).toBeTruthy();
  });

  it('flags clipping, then quiet input on a second check', async () => {
    mockAudio.metering = steady(-0.2);
    await openMicCheck();
    expect(await screen.findByText('Clipping — move back', {}, { timeout: 3000 })).toBeTruthy();
    mockAudio.metering = steady(-45);
    await fireEvent.press(screen.getByLabelText('Check again'));
    expect(await screen.findByText('Too quiet — move closer or check your mic', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('does not record without microphone permission', async () => {
    mockAudio.granted = false;
    await openMicCheck();
    expect(await screen.findByText('Microphone access is off. Allow it to run a mic check.')).toBeTruthy();
    expect(mockCalls).toEqual([]);
  });

  describe('returning from Settings while access is off', () => {
    const { AppState } = require('react-native');
    let listeners: ((s: string) => void)[] = [];
    let spy: jest.SpyInstance;
    beforeEach(() => {
      listeners = [];
      spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((...args: unknown[]) => {
        const cb = args[1] as (s: string) => void;
        listeners.push(cb);
        return { remove: () => (listeners = listeners.filter((l) => l !== cb)) };
      });
    });
    const os = Platform.OS;
    afterEach(() => {
      spy.mockRestore();
      Platform.OS = os;
    });
    const emit = (s: string) => act(async () => listeners.forEach((l) => l(s)));

    it('re-checks the permission when the app comes back and offers the check again once the mic is allowed', async () => {
      mockAudio.granted = false;
      mockAudio.canAskAgain = false;
      await openMicCheck();
      expect(await screen.findByText('Microphone access is off. Allow it to run a mic check.')).toBeTruthy();
      expect(screen.getByLabelText('Open Settings')).toBeTruthy();
      expect(screen.queryByLabelText('Start mic check')).toBeNull();

      mockAudio.granted = true; // allowed in Settings
      await emit('active');
      await waitFor(() => expect(screen.queryByText('Microphone access is off. Allow it to run a mic check.')).toBeNull());
      expect(screen.getByLabelText('Start mic check')).toBeTruthy();
      expect(screen.queryByLabelText('Open Settings')).toBeNull();
      expect(mockCalls).toEqual([]); // nothing records until the user starts the check
      expect(listeners).toHaveLength(0); // the listener is gone once access is back
    }, 15000);

    it('offers to ask again when the mic is still off after returning, and goes back to Settings if it is truly blocked', async () => {
      Platform.OS = 'android';
      mockAudio.granted = false;
      mockAudio.canAskAgain = false;
      await openMicCheck();
      expect(await screen.findByText('Microphone access is off. Allow it to run a mic check.')).toBeTruthy();
      expect(mockAudio.requests).toBe(1);
      await emit('active');
      // The cached block cannot be trusted, so the sheet offers a check that asks again.
      await waitFor(() => expect(screen.getByLabelText('Check again')).toBeTruthy());
      expect(screen.getByText('Microphone access is off. Allow it to run a mic check.')).toBeTruthy();
      expect(screen.queryByLabelText('Open Settings')).toBeNull();
      expect(mockAudio.requests).toBe(1); // nothing is asked until the user taps it

      // Truly blocked: the request answers blocked without a prompt, and Settings is offered again.
      await fireEvent.press(screen.getByLabelText('Check again'));
      await waitFor(() => expect(screen.getByLabelText('Open Settings')).toBeTruthy());
      expect(mockAudio.requests).toBe(2);
      expect(mockCalls).toEqual([]);
    }, 15000);

    it('keeps Open Settings on iOS when the mic is still off after returning (an iOS denial is final)', async () => {
      Platform.OS = 'ios';
      mockAudio.granted = false;
      mockAudio.canAskAgain = false;
      await openMicCheck();
      expect(await screen.findByLabelText('Open Settings')).toBeTruthy();
      await emit('active');
      await act(async () => {});
      expect(screen.getByLabelText('Open Settings')).toBeTruthy();
      expect(screen.queryByLabelText('Check again')).toBeNull();
    }, 15000);

    /*
     * Android: after "Ask every time" in Settings (or an auto-reset) the read still reports the stale
     * block; only a request shows the system dialog again. Jest cannot show the OS dialog itself.
     */
    it('asks again after a stale block instead of sending the user back to Settings', async () => {
      Platform.OS = 'android';
      mockAudio.granted = false;
      mockAudio.canAskAgain = false;
      await openMicCheck();
      expect(await screen.findByLabelText('Open Settings')).toBeTruthy();

      mockAudio.requestAnswer = { granted: true, canAskAgain: true }; // the dialog shows and the user allows
      await emit('active');
      await waitFor(() => expect(screen.getByLabelText('Check again')).toBeTruthy());
      expect(screen.queryByLabelText('Open Settings')).toBeNull();
      mockAudio.metering = steady(-18);
      await fireEvent.press(screen.getByLabelText('Check again'));
      expect(await screen.findByText('Sounds good', {}, { timeout: 3000 })).toBeTruthy();
      expect(mockAudio.requests).toBe(2);
      expect(mockCalls).toContain('record');
    }, 15000);
  });

  it('never starts recording when the sheet closes while the recorder is preparing', async () => {
    let open!: () => void;
    mockAudio.prepareGate = new Promise<void>((r) => (open = r));
    const { view } = await openMicCheck();
    await waitFor(() => expect(mockCalls).toContain('prepare'));
    view.unmount();
    open();
    await waitFor(() => expect(mockCalls.at(-1)).toBe('active:false'));
    await new Promise((r) => setTimeout(r, 20));
    expect(mockCalls).not.toContain('record');
    expect(mockCalls.at(-1)).toBe('active:false');
  });
});

/* B114: the last result for each kind of input is kept (kv) and shown on the next visit. */
describe('Mic check: last result per input', () => {
  const { MIC_MEMORY_KEY } = jest.requireActual('../../features/recording/micCheckMemory');

  async function runCheck(metering: number[], input: typeof mockAudio.input, verdictTitle: string) {
    mockAudio.metering = metering;
    mockAudio.input = input;
    await fireEvent.press(await screen.findByLabelText('Mic check'));
    await fireEvent.press(screen.getByLabelText('Start mic check'));
    expect(await screen.findByText(verdictTitle, {}, { timeout: 3000 })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Done'));
  }

  async function renderPrepare(id: string) {
    mockParams.id = id;
    const Prepare = require('../prepare/[id]').default;
    return renderScreen(<Prepare />);
  }

  it('remembers the result for each input kind, without the device name, and shows it on the next visit', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    await renderPrepare(s.id);
    await runCheck(steady(-160), { name: 'AirPods Pro', type: 'BluetoothHFP', uid: 'bt' }, 'No sound detected');
    await runCheck(steady(-18), { name: 'iPhone Microphone', type: 'MicrophoneBuiltIn', uid: 'built-in' }, 'Sounds good');

    await waitFor(async () => {
      const stored = await mockRepos.kv.get<{ byInput: Record<string, { verdict: string }> }>(MIC_MEMORY_KEY, { byInput: {} });
      expect(stored.byInput.builtIn?.verdict).toBe('good');
      expect(stored.byInput.bluetooth?.verdict).toBe('silent');
    });
    const raw = JSON.stringify(await mockRepos.kv.get(MIC_MEMORY_KEY, null));
    expect(raw).not.toMatch(/AirPods|iPhone Microphone|built-in"|"bt"/);

    // A later visit: the newest result is the row's value and every input's last result is listed.
    await renderPrepare(s.id);
    expect(await screen.findByText('Last checks: Built-in mic: Good · Bluetooth mic: No sound')).toBeTruthy();
    expect(screen.getByText('Good')).toBeTruthy();
  });

  it('builds the list through translations: French puts its space before each colon', async () => {
    const { setLanguage } = require('../../localization/i18n');
    await mockRepos.kv.set(MIC_MEMORY_KEY, {
      version: 1,
      byInput: { builtIn: { verdict: 'good', at: 2 }, bluetooth: { verdict: 'silent', at: 1 } },
    });
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    setLanguage('fr');
    try {
      await renderPrepare(s.id);
      expect(await screen.findByText('Derniers tests : Micro intégré : Bon · Micro Bluetooth : Aucun son')).toBeTruthy();
    } finally {
      setLanguage('en');
    }
  });

  it('shows the usual hint when no check was run yet, and survives corrupt stored data', async () => {
    await mockRepos.kv.set(MIC_MEMORY_KEY, { version: 1, byInput: 'oops' });
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    await renderPrepare(s.id);
    expect(await screen.findByText('Check your mic level before you record')).toBeTruthy();
    expect(screen.queryByText(/^Last checks/)).toBeNull();
  });
});

describe('Mic check copy', () => {
  // The sheet records a few seconds, reads the meter and deletes the clip: nothing is played back.
  // So no language may promise that the user will hear themselves.
  it('describes a level check, not a playback, in all seven languages', () => {
    const { en } = require('../../localization/en');
    const { he } = require('../../localization/he');
    const { es } = require('../../localization/es');
    const { pt } = require('../../localization/pt');
    const { fr } = require('../../localization/fr');
    const { de } = require('../../localization/de');
    const { ar } = require('../../localization/ar');
    const hearYourself =
      /\bhear\b|how you.?ll sound|שומעים איך|escucha c[oó]mo|ou[çc]a como|[ée]coutez|\bhör\b|wie du klingst|سماع/i;
    const dicts = { en, he, es, pt, fr, de, ar } as Record<string, { micCheck: Record<string, string> }>;
    for (const [lang, dict] of Object.entries(dicts)) {
      for (const key of ['row', 'rowHint', 'title', 'intro', 'start']) {
        expect(`${lang}.micCheck.${key}: ${dict.micCheck[key]}`).not.toMatch(hearYourself);
      }
    }
  });
});
