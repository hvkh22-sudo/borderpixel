/**
 * @jest-environment node
 */
/* A recovered take whose file could not be read (no length, no size) showed "0:00" in the Takes list
 * and Home's Recent takes, while the Take screen says it can't be played and omits the length. The
 * lists must not announce or show a length for it; a normal take still shows its length. */
import { screen, waitFor } from '@testing-library/react-native';

import { createRepos, renderScreen } from './testUtils';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/recordings/${name}`, exists: true }),
  exportsDir: () => ({ uri: 'file:///cache/exports' }),
  fileSizeAt: () => 0,
  deleteRecordingFile: jest.fn(),
  availableBytes: () => Number.MAX_SAFE_INTEGER,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

const UNPLAYABLE = "This video can't be played. It may not have been saved completely.";

beforeEach(async () => {
  mockRepos = await createRepos();
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
  // The unreadable take is the newest, so it is listed first.
  await mockRepos.recordings.add({ scriptId: null, fileName: 'good.mp4', durationMs: 65000, width: 1080, height: 1920, status: 'ready', createdAt: 1_700_000_000_000 });
  await mockRepos.recordings.add({ scriptId: null, fileName: 'orphan.mp4', durationMs: 0, width: null, height: null, status: 'recovered', createdAt: 1_700_000_060_000 });
});

/** All text rendered inside a node, flattened. */
function textOf(node: { props: { children?: unknown }; children?: unknown[] }): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (n == null || typeof n === 'boolean') return;
    if (typeof n === 'string' || typeof n === 'number') out.push(String(n));
    else if (Array.isArray(n)) n.forEach(walk);
    else if (typeof n === 'object' && 'children' in (n as object)) walk((n as { children: unknown }).children);
  };
  walk(node.children);
  return out.join('');
}

describe.each([
  ['Takes list', 'takes-item', () => require('../takes').default],
  ['Home recent takes', 'home-take-item', () => require('../index').default],
])('%s', (_name, testID, load) => {
  it('omits the length of an unreadable recovered take and says it cannot be played', async () => {
    const Screen = load();
    await renderScreen(<Screen />);
    await waitFor(() => expect(screen.getAllByTestId(testID)).toHaveLength(2));
    const [unreadable, good] = screen.getAllByTestId(testID);

    const label = unreadable!.props.accessibilityLabel as string;
    expect(label.split(', ')).not.toContain('0:00');
    expect(label).not.toContain('0:00');
    expect(label).toContain(UNPLAYABLE);
    expect(textOf(unreadable!)).not.toContain('0:00');
    expect(textOf(unreadable!)).toContain(UNPLAYABLE);

    expect(good!.props.accessibilityLabel as string).toContain('1:05');
    expect(textOf(good!)).toContain('1:05');
    expect(good!.props.accessibilityLabel as string).not.toContain(UNPLAYABLE);
  });
});
