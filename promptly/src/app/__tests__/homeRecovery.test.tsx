/**
 * @jest-environment node
 */
/* Orphan-recording recovery finishes after Home's first focus load: Home must reload when the
 * recovery result arrives, so "Recent takes" (and the first-run checklist) match the banner.
 * The banner counts only recovered takes that still exist: one deleted from the take screen or Takes
 * must not leave "1 unsaved take was recovered" opening a list without it. */
import { act, screen, waitFor } from '@testing-library/react-native';

import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
/** The latest focus callback Home registered: calling it is Home gaining focus again. */
const mockFocus: { current: () => void | (() => void) } = { current: () => {} };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/recordings/${name}`, exists: true }),
  deleteRecordingFile: jest.fn(),
  exportsDir: () => ({}),
  availableBytes: () => Number.MAX_SAFE_INTEGER,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => ({}),
    // Focus runs once on mount; a reload here comes from the deps changing, or from mockFocus.current().
    useFocusEffect: (cb: () => void | (() => void)) => {
      mockFocus.current = cb;
      React.useEffect(cb, [cb]);
    },
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  mockRepos = await createRepos();
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
  useSession.setState({ recoveredTakeIds: [] });
});

describe('Home after orphan recovery', () => {
  it('shows a recovered take without a refocus', async () => {
    const listSummaries = jest.spyOn(mockRepos.recordings, 'listSummaries');
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await waitFor(() => expect(listSummaries).toHaveBeenCalledTimes(1));
    await act(async () => {
      await listSummaries.mock.results[0]!.value;
    });
    expect(screen.queryAllByTestId('home-take-item')).toHaveLength(0);

    // Bootstrap's recovery registers the orphan file, then publishes the count.
    const orphan = await addRecovered('orphan.mp4');
    await act(async () => {
      useSession.getState().setRecoveredTakes([orphan.id]);
    });

    await waitFor(() => expect(screen.getAllByTestId('home-take-item')).toHaveLength(1));
    expect(screen.getByTestId('home-recovered')).toHaveTextContent(/1 unsaved take was recovered/);
  });

  it('counts only the recovered takes that still exist when Home is back in focus', async () => {
    const a = await addRecovered('take_a.mp4');
    const b = await addRecovered('take_b.mp4');
    useSession.getState().setRecoveredTakes([a.id, b.id]);
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await waitFor(() => expect(screen.getByTestId('home-recovered')).toHaveTextContent(/2 unsaved takes were recovered/));

    // Deleted from the take screen (or Takes), then back on Home.
    await mockRepos.recordings.remove(a.id);
    await act(async () => {
      mockFocus.current();
    });
    await waitFor(() => expect(screen.getByTestId('home-recovered')).toHaveTextContent(/1 unsaved take was recovered/));

    await mockRepos.recordings.remove(b.id);
    await act(async () => {
      mockFocus.current();
    });
    await waitFor(() => expect(screen.queryByTestId('home-recovered')).toBeNull());
  });
});

function addRecovered(fileName: string) {
  return mockRepos.recordings.add({ scriptId: null, fileName, durationMs: 4000, width: null, height: null, status: 'recovered' });
}
