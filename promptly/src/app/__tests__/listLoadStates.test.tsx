/**
 * @jest-environment node
 */
/* Takes list and Library: a failed read says so with Retry, a slow read shows Loading, never "empty". */
import { fireEvent, screen } from '@testing-library/react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

const GENERIC = 'Something went wrong. Please try again.';

beforeEach(async () => {
  mockRepos = await createRepos();
});

afterEach(() => jest.restoreAllMocks());

const lastLog = () => require('../../services/diagnosticsLog').diagnosticsLog.entries().at(-1);

describe('Takes list load states', () => {
  const Takes = () => {
    const Screen = require('../takes').default;
    return <Screen />;
  };

  it('a failed read shows the error and Retry, not "No takes yet", and Retry loads the takes', async () => {
    await mockRepos.recordings.add({ scriptId: null, fileName: 'a.mp4', durationMs: 65_000, width: null, height: null, status: 'ready' });
    jest.spyOn(mockRepos.recordings, 'listSummaries').mockRejectedValueOnce(new Error('SQLITE_IOERR'));
    await renderScreen(<Takes />);
    expect(await screen.findByText(GENERIC)).toBeTruthy();
    expect(screen.queryByText('No takes yet')).toBeNull();
    expect(lastLog()).toMatchObject({ source: 'storage', code: 'takes_load_failed', message: 'SQLITE_IOERR' });

    await fireEvent.press(screen.getByTestId('takes-load-retry'));
    expect(await screen.findByText(/1:05/)).toBeTruthy();
    expect(screen.queryByText(GENERIC)).toBeNull();
  });

  it('a slow read shows Loading, not "No takes yet"', async () => {
    jest.spyOn(mockRepos.recordings, 'listSummaries').mockReturnValue(new Promise(() => {}));
    await renderScreen(<Takes />);
    expect(await screen.findByTestId('loading')).toBeTruthy();
    expect(screen.queryByText('No takes yet')).toBeNull();
  });
});

describe('Library load states', () => {
  const Library = () => {
    const Screen = require('../scripts/index').default;
    return <Screen />;
  };

  it('a failed read shows the error and Retry, not "No scripts yet", and Retry loads the scripts', async () => {
    await mockRepos.scripts.create({ title: 'Morning routine', body: 'wake up' });
    jest.spyOn(mockRepos.scripts, 'list').mockRejectedValueOnce(new Error('SQLITE_IOERR'));
    await renderScreen(<Library />);
    expect(await screen.findByText(GENERIC)).toBeTruthy();
    expect(screen.queryByText('No scripts yet')).toBeNull();
    expect(lastLog()).toMatchObject({ source: 'storage', code: 'library_load_failed', message: 'SQLITE_IOERR' });

    await fireEvent.press(screen.getByTestId('library-load-retry'));
    expect(await screen.findByText('Morning routine')).toBeTruthy();
    expect(screen.queryByText(GENERIC)).toBeNull();
  });

  it('a slow read shows Loading, not "No scripts yet"', async () => {
    jest.spyOn(mockRepos.scripts, 'list').mockReturnValue(new Promise(() => {}));
    await renderScreen(<Library />);
    expect(await screen.findByTestId('loading')).toBeTruthy();
    expect(screen.queryByText('No scripts yet')).toBeNull();
  });
});
