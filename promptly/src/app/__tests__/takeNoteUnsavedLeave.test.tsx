/**
 * @jest-environment node
 */
/*
 * Take screen: while the take note cannot be stored (e.g. SQLITE_FULL on a full phone), leaving is
 * held with Try again / Discard / Cancel, like the script editor. Before this, a failed note write
 * was only logged and the save on leaving was fire-and-forget, so the note was lost silently.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import { createRepos, renderScreen } from './testUtils';
import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockDeleteFile = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  deleteRecordingFile: (...a: unknown[]) => mockDeleteFile(...a),
}));
jest.mock('../../features/recording/finalizeTake', () => ({
  ...jest.requireActual('../../features/recording/finalizeTake'),
  canRestoreAudio: () => false,
  pendingRestore: () => null,
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, status: 'idle', play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, _e: string, initial: unknown) => initial,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
  mockRepos = await createRepos();
  mockDeleteFile.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});

afterEach(() => {
  jest.restoreAllMocks();
  useSession.getState().clearDataWiped();
});

type Prevent = (o: { data: { action: unknown }; repeat: () => void }) => void;
const preventRemove = () => jest.mocked(require('expo-router/react-navigation').usePreventRemove);
const blocking = (): boolean | undefined => preventRemove().mock.calls.at(-1)?.[0];
/** Simulates Back while removal is prevented: calls the screen's latest callback, as the navigator does. */
const tryToLeave = () => {
  const repeat = jest.fn();
  const callback = preventRemove().mock.calls.at(-1)?.[1] as Prevent | undefined;
  callback?.({ data: { action: { type: 'GO_BACK' } }, repeat });
  return repeat;
};
const pressButton = (alert: jest.SpyInstance, label: string) => {
  const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
  const button = buttons.find((b) => b.text === label);
  if (!button) throw new Error(`no "${label}" button in ${JSON.stringify(buttons.map((b) => b.text))}`);
  return button.onPress?.();
};

async function openTake() {
  const r = await mockRepos.recordings.add({
    scriptId: null,
    fileName: 'take.mp4',
    durationMs: 4000,
    width: 1080,
    height: 1920,
    status: 'ready',
  });
  mockParams.id = r.id;
  const Take = require('../take/[id]').default;
  await renderScreen(<Take />);
  const input = await screen.findByTestId('take-note');
  return { r, input };
}

async function failNote(input: ReturnType<typeof screen.getByTestId>) {
  await fireEvent.changeText(input, 'keeper');
  await fireEvent(input, 'endEditing');
  await waitFor(() => expect(screen.getByText('Not saved, retrying…')).toBeTruthy());
}

describe('Take: leaving while the note is not saved', () => {
  it('does not hold Back while the note saves', async () => {
    const { r, input } = await openTake();
    expect(blocking()).toBe(false);
    await fireEvent.changeText(input, 'keeper');
    await fireEvent(input, 'endEditing');
    await waitFor(async () => expect((await mockRepos.recordings.get(r.id))?.note).toBe('keeper'));
    expect(blocking()).toBe(false);
  });

  it('holds Back after a failed note save and offers Try again, which stores the note and then leaves', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { r, input } = await openTake();
    const setNote = jest.spyOn(mockRepos.recordings, 'setNote').mockRejectedValue(new Error('SQLITE_FULL'));
    await failNote(input);
    expect(blocking()).toBe(true);

    const repeat = tryToLeave();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('Latest changes not saved');
    expect(((alert.mock.calls[0]?.[2] ?? []) as AlertButton[]).map((b) => b.text)).toEqual(['Cancel', 'Discard', 'Try again']);
    expect(repeat).not.toHaveBeenCalled();

    // Try again while storage is still full: stays.
    const calls = setNote.mock.calls.length;
    pressButton(alert, 'Try again');
    await waitFor(() => expect(setNote.mock.calls.length).toBe(calls + 1));
    await new Promise((res) => setImmediate(res));
    expect(repeat).not.toHaveBeenCalled();
    expect(blocking()).toBe(true);

    // Storage has room again.
    setNote.mockRestore();
    pressButton(alert, 'Try again');
    await waitFor(() => expect(repeat).toHaveBeenCalledTimes(1));
    expect((await mockRepos.recordings.get(r.id))?.note).toBe('keeper');
  });

  it('leaves without storing the note on Discard, and keeps the take', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { r, input } = await openTake();
    const setNote = jest.spyOn(mockRepos.recordings, 'setNote').mockRejectedValue(new Error('SQLITE_FULL'));
    await failNote(input);
    const calls = setNote.mock.calls.length;
    const repeat = tryToLeave();
    pressButton(alert, 'Discard');
    expect(repeat).toHaveBeenCalledTimes(1);
    screen.unmount();
    await new Promise((res) => setImmediate(res));
    expect(setNote.mock.calls.length).toBe(calls);
    expect((await mockRepos.recordings.get(r.id))?.note ?? null).toBeNull();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it('does not ask about the note once the take itself was deleted', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { input } = await openTake();
    jest.spyOn(mockRepos.recordings, 'setNote').mockRejectedValue(new Error('SQLITE_FULL'));
    await failNote(input);
    await fireEvent.press(screen.getByTestId('take-delete'));
    await pressButton(alert, 'Delete');
    const { router } = require('expo-router');
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    const alerts = alert.mock.calls.length;
    const repeat = tryToLeave();
    expect(repeat).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls.length).toBe(alerts);
  });

  // Delete all returns to Home over this screen: the take was just deleted, so leaving is not held
  // and the note is not retried into its row.
  it('lets Delete all leave without asking about the note or retrying it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { input } = await openTake();
    const setNote = jest.spyOn(mockRepos.recordings, 'setNote').mockRejectedValue(new Error('SQLITE_FULL'));
    await failNote(input);
    expect(blocking()).toBe(true);

    useSession.getState().markDataWiped();
    const calls = setNote.mock.calls.length;
    const repeat = tryToLeave();
    expect(alert).not.toHaveBeenCalled();
    expect(repeat).toHaveBeenCalledTimes(1);
    screen.unmount();
    await new Promise((res) => setImmediate(res));
    expect(setNote.mock.calls.length).toBe(calls);
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });
});
