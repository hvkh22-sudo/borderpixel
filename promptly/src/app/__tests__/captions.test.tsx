/**
 * @jest-environment node
 */
/* Caption flow: generate (mocked recognizer) → script-aware correction → edit → save. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockTranscribe = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
// Burn-in on (TestFlight / diagnostics override) unless a test turns it off like the production build.
let mockBurnInOk = true;
jest.mock('../../services/deviceSupport', () => {
  const actual = jest.requireActual('../../services/deviceSupport');
  return { ...actual, support: { ...actual.support, burnIn: () => (mockBurnInOk ? { ok: true } : { ok: false, reason: 'flag_off' }) } };
});
jest.mock('../../services/transcription', () => ({
  ...jest.requireActual('../../services/transcription'),
  transcribeRecording: (...a: unknown[]) => mockTranscribe(...a),
}));
jest.mock('../../services/files', () => ({ recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }) }));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, _e: string, initial: unknown) => initial,
}));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));

beforeEach(async () => {
  mockRepos = await createRepos();
  mockPush.mockClear();
  mockTranscribe.mockReset();
  mockBurnInOk = true;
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
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Your captions couldn’t be saved. Free up some storage and try again.'));
    expect(router.back).not.toHaveBeenCalled();
    const preventRemove = jest.mocked(require('expo-router/react-navigation').usePreventRemove);
    expect(preventRemove.mock.calls.at(-1)?.[0]).toBe(true);
    expect((await mockRepos.recordings.get(r.id))?.cues).toBeFalsy();
    alert.mockRestore();
  });

  it('offers Open Settings when speech recognition was denied for good', async () => {
    await setupTake();
    const speech = jest.requireMock('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const getPerm = speech.getPermissionsAsync;
    speech.getPermissionsAsync = () => Promise.resolve({ granted: false, canAskAgain: false });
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
    }
  });

  it('says the take no longer exists for an unknown id', async () => {
    mockParams.id = 'gone';
    const Captions = require('../captions/[id]').default;
    await renderScreen(<Captions />);
    expect(await screen.findByText('This take no longer exists.')).toBeTruthy();
    expect(screen.queryByLabelText('Generate captions')).toBeNull();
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
});
