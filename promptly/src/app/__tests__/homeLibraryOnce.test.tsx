/**
 * @jest-environment node
 */
/* A double tap on a Home or Library entry opens its screen once (useSingleFlight), not twice. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  mockRepos = await createRepos();
  mockPush.mockClear();
  useSession.setState({ recoveredTakeIds: [] });
  useSettings.getState().hydrate({ onboardingDone: true });
});

async function doublePress(testID: string) {
  const target = await screen.findByTestId(testID);
  await act(async () => {
    fireEvent.press(target);
    fireEvent.press(target);
  });
  await waitFor(() => expect(mockPush).toHaveBeenCalled());
  // Let any second (unguarded) push land before counting.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
}

describe('Home', () => {
  it('a double tap on a recent script opens the editor once', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-script-item');
    expect(mockPush.mock.calls).toEqual([[`/scripts/${s.id}`]]);
  });

  it('a double tap on the record shortcut opens the setup screen once', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-script-record');
    expect(mockPush.mock.calls).toEqual([[`/prepare/${s.id}`]]);
  });

  it('a double tap on the takes shortcut opens the takes list once', async () => {
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-takes');
    expect(mockPush.mock.calls).toEqual([['/takes']]);
  });

  it('a double tap on the settings shortcut opens settings once', async () => {
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-settings');
    expect(mockPush.mock.calls).toEqual([['/settings']]);
  });

  it('a double tap on See all scripts opens the library once', async () => {
    await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-see-all-scripts');
    expect(mockPush.mock.calls).toEqual([['/scripts']]);
  });

  it('a double tap on See all takes opens the takes list once', async () => {
    const sc = await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    await mockRepos.recordings.add({ scriptId: sc.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-see-all-takes');
    expect(mockPush.mock.calls).toEqual([['/takes']]);
  });

  it('a double tap on the recovered-takes card dismisses it and opens the takes list once', async () => {
    const ids = [];
    for (const fileName of ['take_a.mp4', 'take_b.mp4']) {
      ids.push((await mockRepos.recordings.add({ scriptId: null, fileName, durationMs: 4000, width: null, height: null, status: 'recovered' })).id);
    }
    useSession.setState({ recoveredTakeIds: ids });
    const dismiss = jest.spyOn(useSession.getState(), 'dismissRecovered');
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await doublePress('home-recovered');
    expect(mockPush.mock.calls).toEqual([['/takes']]);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(useSession.getState().recoveredTakeIds).toEqual([]);
    dismiss.mockRestore();
  });
});

describe('Library', () => {
  it('a double tap on a script row opens the editor once', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    const Library = require('../scripts/index').default;
    await renderScreen(<Library />);
    await doublePress('library-script-item');
    expect(mockPush.mock.calls).toEqual([[`/scripts/${s.id}`]]);
  });

  it('a double tap on New script in the empty library opens the create screen once', async () => {
    const Library = require('../scripts/index').default;
    await renderScreen(<Library />);
    await doublePress('library-empty-new');
    expect(mockPush.mock.calls).toEqual([['/create']]);
  });
});
