/**
 * @jest-environment node
 */
/* Editor at large text sizes (audit check 7). On the iOS Simulator at AX5 (CI job 151937015233) the
   editor showed about one line of the script with the keyboard up: the header, title, chips, stats,
   fit meter and the Record footer, all scaled up, took the rest. While the keyboard is up at a large
   text size, the chips, the fit meter and the Record footer step aside; the stats line stays (it
   carries the save state). At the default size, and with the keyboard down, nothing changes.
   The same compact layout is used on a short screen with the keyboard up at the default text size
   (a 360x640 Android phone, a phone in landscape): the fixed items otherwise left the body almost
   no height (see editorLayout.ts). */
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
type MockKeyboardState = { visible: boolean; height: number };
const mockKeyboard = { visible: false, height: 0, set: (_s: MockKeyboardState) => {} };
jest.mock('../../hooks/useKeyboardVisible', () => {
  const React = jest.requireActual('react');
  return {
    useKeyboard: () => {
      const [s, setS] = React.useState({ visible: mockKeyboard.visible, height: mockKeyboard.height });
      mockKeyboard.set = setS;
      return s;
    },
  };
});

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockKeyboard.visible = false;
  mockKeyboard.height = 0;
  Object.assign(mockDims, { width: 390, height: 844, fontScale: 1 });
});

afterEach(() => jest.restoreAllMocks());

const Editor = () => {
  const Screen = require('../scripts/[id]').default;
  return <Screen />;
};

async function open(fontScale: number, dims: Partial<typeof mockDims> = {}) {
  Object.assign(mockDims, { fontScale, ...dims });
  const s = await mockRepos.scripts.create({ title: 'Draft', body: 'One two three four five six seven eight' });
  mockParams.id = s.id;
  await renderScreen(<Editor />);
  await screen.findByTestId('editor-folder-chip');
}

// A typical iOS portrait keyboard with the suggestions bar is about 336 high.
const keyboard = (visible: boolean, height = visible ? 336 : 0) => act(() => mockKeyboard.set({ visible, height }));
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

it('hides the chips and Record on a short screen with the keyboard up at the default text size', async () => {
  // A 360x640 dp Android phone with a 275 dp keyboard: 365 dp left for the whole editor.
  await open(1, { width: 360, height: 640 });
  expect(secondary()).toEqual(['editor-folder-chip', 'editor-record']);
  await keyboard(true, 275);
  expect(secondary()).toEqual([]);
  expect(screen.getByTestId('editor-body')).toBeTruthy();
  expect(screen.getByTestId('editor-stats')).toBeTruthy();
  await keyboard(false);
  expect(secondary()).toEqual(['editor-folder-chip', 'editor-record']);
});

it('keeps the normal layout on a tall screen with the same keyboard', async () => {
  await open(1, { width: 412, height: 915 });
  await keyboard(true, 275);
  expect(secondary()).toEqual(['editor-folder-chip', 'editor-record']);
});
