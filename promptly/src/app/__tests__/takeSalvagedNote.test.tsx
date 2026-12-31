/**
 * @jest-environment node
 */
/* A take salvaged in the session (recorder error mid-take, or the recorder never confirming the user's
   own Stop) was labelled "Recording was interrupted" even after a Stop, hid the "end may be missing"
   note on first view, and later said "Recovered after Camfident closed" although the app never closed.
   Startup recovery after a real close keeps its own text. */
import { screen, waitFor } from '@testing-library/react-native';

import { createRepos, renderScreen } from './testUtils';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
/** The status the mocked player reports through its statusChange event. */
let mockStatus: string | undefined;
const mockPlay = jest.fn();
const mockDeleteFile = jest.fn();
/** Whether the take's kept audio could be merged back (Restore sound offered for a take saved without it). */
let mockCanRestore = false;

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/deviceSupport', () => {
  const actual = jest.requireActual('../../services/deviceSupport');
  return { ...actual, support: { ...actual.support, captions: () => ({ ok: true }) } };
});
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  deleteRecordingFile: (...a: unknown[]) => mockDeleteFile(...a),
}));
jest.mock('../../features/recording/finalizeTake', () => ({
  ...jest.requireActual('../../features/recording/finalizeTake'),
  canRestoreAudio: () => mockCanRestore,
  pendingRestore: () => null,
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, status: 'idle', play: mockPlay, pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, e: string, initial: unknown) =>
    e === 'statusChange' && mockStatus ? { status: mockStatus } : initial,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

const INTERRUPTED = 'Recording was interrupted. Everything up to that point was saved.';
const SALVAGED = 'This take ended unexpectedly. The end of the video may be missing.';
const APP_CLOSED = 'Recovered after Camfident closed during recording. The end of the video may be missing.';

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
  mockRepos = await createRepos();
  mockStatus = undefined;
  mockCanRestore = false;
  mockPlay.mockClear();
  mockDeleteFile.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});

/** In-session salvage registers the take with its script; startup recovery registers it without one. */
async function openRecovered(opts: { inSession: boolean; params?: Record<string, string> }) {
  const script = opts.inSession ? await mockRepos.scripts.create({ title: 'S', body: 'Hello there' }) : null;
  const r = await mockRepos.recordings.add({
    scriptId: script?.id ?? null,
    fileName: 'take.mp4',
    durationMs: 4000,
    width: 1080,
    height: 1920,
    status: 'recovered',
  });
  Object.assign(mockParams, { id: r.id, ...opts.params });
  const Take = require('../take/[id]').default;
  await renderScreen(<Take />);
  await waitFor(() => screen.getByTestId('take-delete'));
}

it('Stop then a stop-watchdog salvage: no interrupted notice, the truncation note is shown', async () => {
  await openRecovered({ inSession: true });
  expect(screen.queryByText(INTERRUPTED)).toBeNull();
  expect(screen.getByTestId('take-recovered-note')).toHaveTextContent(SALVAGED);
  expect(screen.queryByText(APP_CLOSED)).toBeNull();
});

it('a mid-take recorder error salvage: the interrupted notice and the truncation note are both shown', async () => {
  await openRecovered({ inSession: true, params: { notice: 'interrupted' } });
  expect(screen.getByText(INTERRUPTED)).toBeTruthy();
  expect(screen.getByTestId('take-recovered-note')).toHaveTextContent(SALVAGED);
});

it('a salvaged take reopened later (no notice) says it ended unexpectedly, not that the app closed', async () => {
  await openRecovered({ inSession: true });
  expect(screen.getByTestId('take-recovered-note')).toHaveTextContent(SALVAGED);
  expect(screen.queryByText(APP_CLOSED)).toBeNull();
});

it('a take recovered at startup after the app really closed keeps its text', async () => {
  await openRecovered({ inSession: false });
  expect(screen.getByTestId('take-recovered-note')).toHaveTextContent(APP_CLOSED);
  expect(screen.queryByText(SALVAGED)).toBeNull();
  // Never deleted automatically: the user decides.
  expect(mockDeleteFile).not.toHaveBeenCalled();
});

it('switches the audio session to playback when the take screen opens', async () => {
  const setMode = jest.spyOn(require('expo-audio') as typeof import('expo-audio'), 'setAudioModeAsync');
  const Take = require('../take/[id]').default;
  await renderScreen(<Take />);
  await waitFor(() => expect(setMode).toHaveBeenCalledWith({ allowsRecording: false, playsInSilentMode: true }));
  setMode.mockRestore();
});
