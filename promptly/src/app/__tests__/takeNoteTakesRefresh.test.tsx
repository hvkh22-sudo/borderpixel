/**
 * @jest-environment node
 */
/*
 * Takes list after editing a take note, against Expo Router's real stack. The note saves 600 ms
 * after typing stops, or when the field ends editing, the app goes to the background or the Take
 * screen unmounts. Popping the Take screen focuses the Takes list, which loads at once, before the
 * save on unmount has reached storage: the row kept showing the old note until the next visit.
 * Fixed like the script editor (B100): the Take screen saves the note when it loses focus, and a
 * stored note bumps the session's takes version, which the Takes list loads with.
 */
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { createRepos } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('expo-router/react-navigation', () => jest.requireActual('expo-router/react-navigation'));
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  deleteRecordingFile: jest.fn(),
  fileSizeAt: () => 1000,
}));
jest.mock('../../features/recording/finalizeTake', () => ({
  ...jest.requireActual('../../features/recording/finalizeTake'),
  canRestoreAudio: () => false,
  pendingRestore: () => null,
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, status: 'idle', play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, _e: string, initial: unknown) => initial,
}));

// Load (and, on a cold Jest cache, transform) the screens once, outside the tests' time budget.
beforeAll(() => {
  require('../takes');
  require('../take/[id]');
}, 60_000);

beforeEach(async () => {
  mockRepos = await createRepos();
  useSession.setState(useSession.getInitialState());
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
});

afterEach(() => jest.restoreAllMocks());

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

const routes = () => ({
  _layout: { default: Layout, unstable_settings: { initialRouteName: 'takes' } },
  takes: require('../takes').default,
  'take/[id]': require('../take/[id]').default,
});

it('shows the new note in the Takes list when the Take screen is left right after typing', async () => {
  const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: 1080, height: 1920, status: 'ready' });
  await mockRepos.recordings.setNote(take.id, 'old note');
  // A write takes a moment to reach storage on a phone; the list's load is quicker.
  const realSetNote = mockRepos.recordings.setNote.bind(mockRepos.recordings);
  jest.spyOn(mockRepos.recordings, 'setNote').mockImplementation(async (...args) => {
    await new Promise((r) => setTimeout(r, 50));
    return realSetNote(...args);
  });

  await renderRouter(routes(), { initialUrl: '/takes' });
  expect((await screen.findByTestId('takes-item-note')).props.children).toBe('old note');

  await fireEvent.press(screen.getByTestId('takes-item'));
  await fireEvent.changeText(await screen.findByTestId('take-note'), 'new note');
  // Back well before the 600 ms autosave, without ending editing first (a quick back swipe).
  await act(async () => router.back());

  await waitFor(() => expect(screen.getByTestId('takes-item-note').props.children).toBe('new note'));
  expect((await mockRepos.recordings.get(take.id))?.note).toBe('new note');
});
