/**
 * @jest-environment node
 */
/* A take whose file cannot be read (a recovered take from an unfinished MP4, or a corrupt file) opened
   as a black player with "Duration 0:00", the recovered note, and Captions / Export enabled. It must
   say the video can't be played, offer only Delete / Retake, and never delete the file by itself. */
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

const UNPLAYABLE = "This video can't be played. It may not have been saved completely.";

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

async function openTake(rec: {
  durationMs: number;
  width: number | null;
  height: number | null;
  status: 'ready' | 'recovered';
  audioMissing?: boolean;
}) {
  const script = await mockRepos.scripts.create({ title: 'S', body: 'Hello there' });
  const r = await mockRepos.recordings.add({ scriptId: script.id, fileName: 'take.mp4', ...rec });
  mockParams.id = r.id;
  const Take = require('../take/[id]').default;
  await renderScreen(<Take />);
  await waitFor(() => screen.getByTestId('take-delete'));
}

function expectUnplayable() {
  expect(screen.getByTestId('take-unplayable')).toHaveTextContent(UNPLAYABLE);
  expect(screen.getByTestId('take-captions')).toBeDisabled();
  expect(screen.getByTestId('take-export')).toBeDisabled();
  expect(screen.getByTestId('take-delete')).not.toBeDisabled();
  expect(screen.getByTestId('take-retake')).not.toBeDisabled();
  expect(screen.queryByText(/Duration/)).toBeNull();
  expect(screen.queryByTestId('take-recovered-note')).toBeNull();
  expect(mockPlay).not.toHaveBeenCalled();
  // Never deleted automatically: the user decides.
  expect(mockDeleteFile).not.toHaveBeenCalled();
}

it('says a recovered take that could not be read (no duration, no size) cannot be played', async () => {
  await openTake({ durationMs: 0, width: null, height: null, status: 'recovered' });
  expectUnplayable();
});

it('says a take cannot be played when the player reports an error', async () => {
  mockStatus = 'error';
  await openTake({ durationMs: 4000, width: 1080, height: 1920, status: 'ready' });
  expectUnplayable();
});

it('plays a normal take as before', async () => {
  await openTake({ durationMs: 4000, width: 1080, height: 1920, status: 'ready' });
  expect(screen.queryByTestId('take-unplayable')).toBeNull();
  expect(screen.getByTestId('take-captions')).not.toBeDisabled();
  expect(screen.getByTestId('take-export')).not.toBeDisabled();
  expect(screen.getByText(/Duration 0:04/)).toBeTruthy();
  expect(mockPlay).toHaveBeenCalled();
});

it('plays a readable recovered take and keeps its recovered note', async () => {
  await openTake({ durationMs: 4000, width: 1080, height: 1920, status: 'recovered' });
  expect(screen.queryByTestId('take-unplayable')).toBeNull();
  expect(screen.getByTestId('take-recovered-note')).toBeTruthy();
  expect(screen.getByTestId('take-export')).not.toBeDisabled();
});

const SAVED_NO_AUDIO = 'Saved without sound: the audio could not be added to this video.';

it('does not offer Restore sound, or say it was saved without sound, once the video cannot be played', async () => {
  // Merging the kept audio into an unreadable video can only fail; the unplayable message says enough.
  mockStatus = 'error';
  mockCanRestore = true;
  mockParams.audioIssue = '1';
  await openTake({ durationMs: 4000, width: 1080, height: 1920, status: 'ready', audioMissing: true });
  expectUnplayable();
  expect(screen.queryByTestId('take-restore-sound')).toBeNull();
  expect(screen.queryByText(SAVED_NO_AUDIO)).toBeNull();
});

it('still offers Restore sound for a playable take saved without sound', async () => {
  mockCanRestore = true;
  await openTake({ durationMs: 4000, width: 1080, height: 1920, status: 'ready', audioMissing: true });
  expect(screen.queryByTestId('take-unplayable')).toBeNull();
  expect(screen.getByTestId('take-restore-sound')).toBeTruthy();
  expect(screen.getByText(SAVED_NO_AUDIO)).toBeTruthy();
});
