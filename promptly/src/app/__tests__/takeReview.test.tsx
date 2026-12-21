/**
 * @jest-environment node
 */
/* Take review: best take (one per script) and a private note, shown in the Takes list. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { TakeReview } from '../../features/recording/TakeReview';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return { router: { push: jest.fn() }, useLocalSearchParams: () => ({}), useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]) };
});

const take = (scriptId: string | null, fileName: string) => mockRepos.recordings.add({ scriptId, fileName, durationMs: 4000, width: null, height: null, status: 'ready' });

beforeEach(async () => {
  mockRepos = await createRepos();
});

it('marks the best take and unmarks the script’s previous best', async () => {
  const a = await take('s1', 'a.mp4');
  const b = await take('s1', 'b.mp4');
  await mockRepos.recordings.setBest(a.id, true);
  const onChanged = jest.fn();
  await renderScreen(<TakeReview id={b.id} isBest={false} note={null} onChanged={onChanged} />);
  expect(screen.getByText('Mark as best take')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('take-best'));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect((await mockRepos.recordings.get(b.id))?.isBest).toBe(true);
  expect((await mockRepos.recordings.get(a.id))?.isBest).toBe(false);
});

// Code review 2026-12-09 #7: a quick double tap left the take marked.
it('ends where the second of two quick taps left it', async () => {
  const a = await take('s1', 'a.mp4');
  const onChanged = jest.fn();
  await renderScreen(<TakeReview id={a.id} isBest={false} note={null} onChanged={onChanged} />);
  await fireEvent.press(screen.getByTestId('take-best'));
  expect(screen.getByText('Best take')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('take-best'));
  expect(screen.getByText('Mark as best take')).toBeTruthy();
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  expect((await mockRepos.recordings.get(a.id))?.isBest).toBe(false);
});

it('shows the stored state when the write fails', async () => {
  const a = await take('s1', 'a.mp4');
  jest.spyOn(mockRepos.recordings, 'setBest').mockRejectedValueOnce(new Error('disk'));
  const onChanged = jest.fn();
  await renderScreen(<TakeReview id={a.id} isBest={false} note={null} onChanged={onChanged} />);
  await fireEvent.press(screen.getByTestId('take-best'));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(screen.getByText('Mark as best take')).toBeTruthy();
  expect((await mockRepos.recordings.get(a.id))?.isBest).toBe(false);
});

it('saves the note when editing ends and when the screen goes away', async () => {
  const a = await take('s1', 'a.mp4');
  const view = await renderScreen(<TakeReview id={a.id} isBest={false} note={null} onChanged={() => {}} />);
  const input = screen.getByTestId('take-note');
  await fireEvent.changeText(input, '  good energy  ');
  await fireEvent(input, 'endEditing');
  await waitFor(async () => expect((await mockRepos.recordings.get(a.id))?.note).toBe('good energy'));
  // Typed, then left without ending the edit (back swipe): still saved.
  await fireEvent.changeText(input, 'good energy, redo line 3');
  view.unmount();
  await waitFor(async () => expect((await mockRepos.recordings.get(a.id))?.note).toBe('good energy, redo line 3'));
});

it('shows the best mark and the note in the Takes list', async () => {
  const a = await take('s1', 'a.mp4');
  await take('s1', 'b.mp4');
  await mockRepos.recordings.setBest(a.id, true);
  await mockRepos.recordings.setNote(a.id, 'the keeper');
  const Takes = require('../takes').default;
  await renderScreen(<Takes />);
  await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(2));
  expect(screen.getByText('the keeper')).toBeTruthy();
  // Only the best take carries the mark; the note is part of the row's spoken label.
  expect(screen.getAllByLabelText(/^Best take, /)).toHaveLength(1);
  expect(screen.getByLabelText(/^Best take, .*the keeper$/)).toBeTruthy();
});

it('saves the note shortly after typing stops, without a blur', async () => {
  const a = await take('s1', 'a.mp4');
  await renderScreen(<TakeReview id={a.id} isBest={false} note={null} onChanged={jest.fn()} />);
  await fireEvent.changeText(screen.getByTestId('take-note'), 'keeper');
  expect((await mockRepos.recordings.get(a.id))?.note).toBeNull();
  await waitFor(async () => expect((await mockRepos.recordings.get(a.id))?.note).toBe('keeper'), { timeout: 2000 });
});

it('saves the note when the app goes to the background', async () => {
  const { AppState } = require('react-native');
  const listeners: ((s: string) => void)[] = [];
  // The preset's AppState.addEventListener is already a mock; wrap it and put it back afterwards.
  const original = AppState.addEventListener;
  AppState.addEventListener = (type: string, listener: (s: string) => void) => {
    listeners.push(listener);
    return { remove: () => {} };
  };
  try {
    const a = await take('s1', 'a.mp4');
    const view = await renderScreen(<TakeReview id={a.id} isBest={false} note={null} onChanged={() => {}} />);
    await fireEvent.changeText(screen.getByTestId('take-note'), 'typed, then home button');
    expect(listeners).toHaveLength(1);
    listeners[0]!('background');
    await waitFor(async () => expect((await mockRepos.recordings.get(a.id))?.note).toBe('typed, then home button'));
    view.unmount();
  } finally {
    AppState.addEventListener = original;
  }
});

// iOS reports 'inactive' first (app switcher, Control Center, an incoming call), and the app can be
// killed from the switcher with no 'background' event: the note is written then, not on the debounce.
it('saves the note at once when the app becomes inactive, before the typing debounce', async () => {
  const { AppState } = require('react-native');
  const listeners: ((s: string) => void)[] = [];
  const original = AppState.addEventListener;
  AppState.addEventListener = (type: string, listener: (s: string) => void) => {
    listeners.push(listener);
    return { remove: () => {} };
  };
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  try {
    const a = await take('s1', 'a.mp4');
    const view = await renderScreen(<TakeReview id={a.id} isBest={false} note={null} onChanged={() => {}} />);
    await fireEvent.changeText(screen.getByTestId('take-note'), 'typed, then app switcher');
    await act(() => jest.advanceTimersByTimeAsync(100));
    expect((await mockRepos.recordings.get(a.id))?.note).toBeNull(); // the 600 ms debounce has not fired
    await act(async () => listeners.forEach((l) => l('inactive')));
    await act(() => jest.advanceTimersByTimeAsync(100)); // 200 ms in all: still before the debounce
    expect((await mockRepos.recordings.get(a.id))?.note).toBe('typed, then app switcher');
    view.unmount();
  } finally {
    jest.useRealTimers();
    AppState.addEventListener = original;
  }
});

it('retries clearing the note after a failed write', async () => {
  const a = await take('s1', 'a.mp4');
  await mockRepos.recordings.setNote(a.id, 'old');
  const setNote = jest.spyOn(mockRepos.recordings, 'setNote').mockRejectedValueOnce(new Error('disk full'));
  await renderScreen(<TakeReview id={a.id} isBest={false} note="old" onChanged={() => {}} />);
  const input = screen.getByTestId('take-note');
  await fireEvent.changeText(input, '');
  await fireEvent(input, 'endEditing');
  await waitFor(() => expect(setNote).toHaveBeenCalledTimes(1));
  // The clear failed, so the database still holds "old"; ending the edit again must write.
  await fireEvent(input, 'endEditing');
  await waitFor(() => expect(setNote).toHaveBeenCalledTimes(2));
  await waitFor(async () => expect((await mockRepos.recordings.get(a.id))?.note ?? null).toBeNull());
});

// A failed note write (e.g. SQLITE_FULL on a full phone) was only logged: nothing said the note was
// not stored and nothing tried again, so it was lost when the user left the take.
it('says the note is not saved and retries on a timer until it is stored', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  try {
    const a = await take('s1', 'a.mp4');
    const setNote = jest.spyOn(mockRepos.recordings, 'setNote').mockRejectedValue(new Error('SQLITE_FULL'));
    const onNoteFailedChange = jest.fn();
    const view = await renderScreen(
      <TakeReview id={a.id} isBest={false} note={null} onChanged={() => {}} onNoteFailedChange={onNoteFailedChange} />,
    );
    const input = screen.getByTestId('take-note');
    expect(screen.queryByText('Not saved, retrying…')).toBeNull();
    await fireEvent.changeText(input, 'keeper');
    await fireEvent(input, 'endEditing');
    await act(() => jest.advanceTimersByTimeAsync(1000));
    expect(screen.getByText('Not saved, retrying…')).toBeTruthy();
    expect(onNoteFailedChange).toHaveBeenLastCalledWith(true);

    // Still failing: tried again on the timer, and still says so.
    const calls = setNote.mock.calls.length;
    await act(() => jest.advanceTimersByTimeAsync(5000));
    expect(setNote.mock.calls.length).toBeGreaterThan(calls);
    expect(screen.getByText('Not saved, retrying…')).toBeTruthy();

    // Storage has room again: the next retry stores the note and the message goes away.
    setNote.mockRestore();
    await act(() => jest.advanceTimersByTimeAsync(5000));
    expect((await mockRepos.recordings.get(a.id))?.note).toBe('keeper');
    expect(screen.queryByText('Not saved, retrying…')).toBeNull();
    expect(onNoteFailedChange).toHaveBeenLastCalledWith(false);

    // No retry timer outlives the screen.
    const later = jest.spyOn(mockRepos.recordings, 'setNote');
    view.unmount();
    await act(() => jest.advanceTimersByTimeAsync(20000));
    expect(later).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
