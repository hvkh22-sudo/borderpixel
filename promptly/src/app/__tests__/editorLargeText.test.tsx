/**
 * @jest-environment node
 */
/* Editor at large text sizes (audit check 7). On the iOS Simulator at AX5 (CI job 151937015233) the
   editor showed about one line of the script with the keyboard up: the header, title, chips, stats,
   fit meter and the Record footer, all scaled up, took the rest. While the keyboard is up at a large
   text size, the chips, the fit meter and the Record footer step aside; the stats line stays (it
   carries the save state). At the default size, and with the keyboard down, nothing changes. */
import { act, screen } from '@testing-library/react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

// The keyboard hook is tested on its own (src/hooks/__tests__/useKeyboardVisible.test.tsx).
const mockKeyboard = { visible: false, set: (_v: boolean) => {} };
jest.mock('../../hooks/useKeyboardVisible', () => {
  const React = jest.requireActual('react');
  return {
    useKeyboardVisible: () => {
      const [v, setV] = React.useState(mockKeyboard.visible);
      mockKeyboard.set = setV;
      return v;
    },
  };
});

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockKeyboard.visible = false;
});

afterEach(() => jest.restoreAllMocks());

const Editor = () => {
  const Screen = require('../scripts/[id]').default;
  return <Screen />;
};

async function open(fontScale: number) {
  Object.assign(mockDims, { fontScale });
  const s = await mockRepos.scripts.create({ title: 'Draft', body: 'One two three four five six seven eight' });
  mockParams.id = s.id;
  await renderScreen(<Editor />);
  await screen.findByTestId('editor-folder-chip');
}

const keyboard = (visible: boolean) => act(() => mockKeyboard.set(visible));
const secondary = () => ['editor-folder-chip', 'editor-record'].filter((id) => screen.queryByTestId(id));

it('keeps the chips, fit meter and Record at the default text size with the keyboard up', async () => {
  await open(1);
  await keyboard(true);
  expect(secondary()).toEqual(['editor-folder-chip', 'editor-record']);
  expect(screen.getByTestId('editor-body')).toBeTruthy();
});

it('hides the chips and Record while the keyboard is up at a large text size, and brings them back', async () => {
  await open(1.8);
  expect(secondary()).toEqual(['editor-folder-chip', 'editor-record']);
  await keyboard(true);
  expect(secondary()).toEqual([]);
  // The body and the save state stay.
  expect(screen.getByTestId('editor-body')).toBeTruthy();
  expect(screen.getByTestId('editor-stats')).toBeTruthy();
  await keyboard(false);
  expect(secondary()).toEqual(['editor-folder-chip', 'editor-record']);
});
