/**
 * @jest-environment node
 */
/* Script editor: a failed load says so with Retry; failing autosaves say "Not saved" until one succeeds. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};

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

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});

afterEach(() => jest.restoreAllMocks());

const Editor = () => {
  const Screen = require('../scripts/[id]').default;
  return <Screen />;
};
const codes = (): string[] => require('../../services/diagnosticsLog').diagnosticsLog.entries().map((e: { code: string }) => e.code);
const stats = () => {
  const node = screen.getByTestId('editor-stats');
  const flat = (c: unknown): string => (Array.isArray(c) ? c.map(flat).join('') : String(c ?? ''));
  return flat(node.props.children);
};

describe('Editor load failure', () => {
  it('shows the error and Retry (not a disabled empty editor), logs it, and Retry loads the script', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    jest.spyOn(mockRepos.scripts, 'get').mockRejectedValueOnce(new Error('SQLITE_IOERR'));
    await renderScreen(<Editor />);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.queryByTestId('editor-body')).toBeNull();
    expect(codes()).toContain('editor_load_failed');

    await fireEvent.press(screen.getByTestId('editor-load-retry'));
    expect(await screen.findByDisplayValue('Hello there')).toBeTruthy();
    expect(screen.getByTestId('editor-body').props.editable).toBe(true);
  });
});

describe('Editor autosave failure', () => {
  it('says "Not saved, retrying…" and logs it when a save fails, then "Saved" after a later success', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const input = await screen.findByDisplayValue('Hello there');
    jest.spyOn(mockRepos.scripts, 'update').mockRejectedValueOnce(new Error('SQLITE_FULL'));

    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    expect(codes()).toContain('script_save_failed');
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there');

    await fireEvent.changeText(input, 'Hello there, creators!');
    await waitFor(() => expect(stats()).toMatch(/· Saved$/));
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there, creators!');
  });

  // The stats line is not a live region, so a screen reader would not hear that the text is not saved.
  it('announces "Not saved" once on every platform while saves keep failing, then "Saved" when one succeeds', async () => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    said.mockClear();
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
      mockParams.id = s.id;
      await renderScreen(<Editor />);
      const input = await screen.findByDisplayValue('Hello there');
      jest.spyOn(mockRepos.scripts, 'update').mockRejectedValueOnce(new Error('SQLITE_FULL')).mockRejectedValueOnce(new Error('SQLITE_FULL'));

      await fireEvent.changeText(input, 'Hello there, creators');
      await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
      await fireEvent.changeText(input, 'Hello there, creators.');
      await waitFor(() => expect(mockRepos.scripts.update).toHaveBeenCalledTimes(2));
      expect(said.mock.calls.filter(([m]) => m === 'Not saved, retrying…')).toHaveLength(1);
      expect(said).not.toHaveBeenCalledWith('Saved');

      await fireEvent.changeText(input, 'Hello there, creators!');
      await waitFor(() => expect(stats()).toMatch(/· Saved$/));
      expect(said).toHaveBeenLastCalledWith('Saved');
      expect(said.mock.calls.filter(([m]) => m === 'Not saved, retrying…')).toHaveLength(1);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });

  it('retries a failed save on its own after a few seconds, with no further edit', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    try {
      const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
      mockParams.id = s.id;
      await renderScreen(<Editor />);
      const input = await screen.findByDisplayValue('Hello there');
      const update = jest.spyOn(mockRepos.scripts, 'update').mockRejectedValueOnce(new Error('SQLITE_BUSY'));
      const failures = () => codes().filter((c) => c === 'script_save_failed').length;
      const before = failures();

      await fireEvent.changeText(input, 'Hello there, creators');
      await act(() => jest.advanceTimersByTimeAsync(600));
      await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
      expect(update).toHaveBeenCalledTimes(1);

      await act(() => jest.advanceTimersByTimeAsync(5000));
      await waitFor(() => expect(stats()).toMatch(/· Saved$/));
      expect(update).toHaveBeenCalledTimes(2);
      expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there, creators');
      // One failure, one log entry.
      expect(failures() - before).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
