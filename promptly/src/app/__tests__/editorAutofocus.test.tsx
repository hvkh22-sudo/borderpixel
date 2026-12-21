/**
 * @jest-environment node
 */
/* A new blank script opens with the keyboard up: the body field is focused once its (empty) text has
 * loaded. React Native reads `autoFocus` only when the input mounts, which is before the async load,
 * so the screen focuses the field itself. Real storage (node:sqlite). */
import { act, screen, waitFor } from '@testing-library/react-native';
import { TextInput } from 'react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
/** Focus effects of the mounted screen, so a test can blur and refocus it while it stays mounted. */
const mockFocus = { entries: new Set<{ cb: () => void | (() => void); cleanup?: void | (() => void) }>() };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) =>
      React.useEffect(() => {
        const entry = { cb, cleanup: cb() };
        mockFocus.entries.add(entry);
        return () => {
          mockFocus.entries.delete(entry);
          const cleanup = entry.cleanup;
          entry.cleanup = undefined;
          if (cleanup) cleanup();
        };
      }, [cb]),
    Stack: { Screen: () => null },
  };
});

const blur = () =>
  act(async () =>
    mockFocus.entries.forEach((e) => {
      const cleanup = e.cleanup;
      e.cleanup = undefined;
      if (cleanup) cleanup();
    }),
  );
const refocus = () => act(async () => mockFocus.entries.forEach((e) => void (e.cleanup = e.cb())));

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});
afterEach(() => jest.restoreAllMocks());

/** The mocked TextInput's `focus` is one shared jest.fn on its prototype: cleared for each test. */
const spyFocus = () => {
  const focus = jest.spyOn(TextInput.prototype, 'focus');
  focus.mockClear();
  return focus;
};

const Editor = () => {
  const Screen = require('../scripts/[id]').default;
  return <Screen />;
};
/** Lets the deferred focus (next frame) run. */
const nextFrames = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

describe('Editor body focus on open', () => {
  it('focuses the body once a blank script has loaded', async () => {
    const focus = spyFocus();
    const s = await mockRepos.scripts.create({ title: '', body: '' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await waitFor(() => expect(screen.getByTestId('editor-body').props.editable).toBe(true));
    await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));

    // Coming back to the screen (e.g. from Studio) reloads it but does not pull the keyboard up again.
    await blur();
    await refocus();
    await nextFrames();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('does not focus the body of a script that has text', async () => {
    const focus = spyFocus();
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    expect(await screen.findByDisplayValue('Hello there')).toBeTruthy();
    await nextFrames();
    expect(focus).not.toHaveBeenCalled();
  });

  it('does not focus when the screen is left before the next frame', async () => {
    const focus = spyFocus();
    // Frames run only when the test says so, so the screen can unmount between the load and the focus.
    const frames = new Map<number, FrameRequestCallback>();
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.set(frames.size + 1, cb);
      return frames.size;
    });
    jest.spyOn(global, 'cancelAnimationFrame').mockImplementation((id) => void (id != null && frames.delete(id)));
    const s = await mockRepos.scripts.create({ title: '', body: '' });
    mockParams.id = s.id;
    const view = await renderScreen(<Editor />);
    await waitFor(() => expect(screen.getByTestId('editor-body').props.editable).toBe(true));
    await view.unmount();
    await act(() => frames.forEach((cb) => cb(0)));
    expect(focus).not.toHaveBeenCalled();
  });
});
