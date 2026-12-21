/**
 * @jest-environment node
 */
/* Orphan-recording recovery finishes after Home's first focus load: Home must reload when the
 * recovery result arrives, so "Recent takes" (and the first-run checklist) match the banner. */
import { act, screen, waitFor } from '@testing-library/react-native';

import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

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
    // Focus runs once on mount; a reload here can only come from the deps changing.
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  mockRepos = await createRepos();
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
  useSession.setState({ recoveredTakes: 0 });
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
    await mockRepos.recordings.add({ scriptId: null, fileName: 'orphan.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
    await act(async () => {
      useSession.getState().setRecoveredTakes(1);
    });

    await waitFor(() => expect(screen.getAllByTestId('home-take-item')).toHaveLength(1));
  });
});
