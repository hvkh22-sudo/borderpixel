/**
 * @jest-environment node
 */
/* The take note sits below the tall video, so on iOS it was always under the keyboard once focused:
   the take screen did not ask Screen for its KeyboardAvoidingView. The note field must be inside one. */
import { screen, waitFor } from '@testing-library/react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), useEvent: (_p: unknown, _e: string, initial: unknown) => initial }));
// The real KeyboardAvoidingView renders a plain View; mark it so the host tree shows where it is.
jest.mock('react-native/Libraries/Components/Keyboard/KeyboardAvoidingView', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const KeyboardAvoidingView = ({ children, behavior: _b, keyboardVerticalOffset: _o, ...rest }: Record<string, unknown>) =>
    React.createElement(View, { ...rest, testID: 'keyboard-avoiding' }, children);
  return { __esModule: true, default: KeyboardAvoidingView };
});
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

type Node = { props: { testID?: string }; parent: Node | null };
const insideKeyboardAvoidingView = (n: Node | null): boolean =>
  !n ? false : n.props.testID === 'keyboard-avoiding' || insideKeyboardAvoidingView(n.parent);

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});

it('keeps the take note above the keyboard', async () => {
  const r = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  mockParams.id = r.id;
  const Take = require('../take/[id]').default;
  await renderScreen(<Take />);
  const note = await waitFor(() => screen.getByTestId('take-note'));
  expect(insideKeyboardAvoidingView(note as unknown as Node)).toBe(true);
  // The footer buttons move up with the keyboard too, rather than being covered.
  expect(insideKeyboardAvoidingView(screen.getByTestId('take-export') as unknown as Node)).toBe(true);
});
