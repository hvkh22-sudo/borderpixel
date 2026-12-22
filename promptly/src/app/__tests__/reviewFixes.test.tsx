/**
 * @jest-environment node
 */
/* Editor ↔ Studio sync, auto titles, data deletion and paywall defaults (real SQLite). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Alert, TextInput } from 'react-native';

import { useSettings } from '../../state/settings';
import { createRepos, OK_BUTTON, renderScreen } from './testUtils';
// Screens load with the module (babel-jest hoists the jest.mock calls below above these imports), so
// the cold import of a screen and its dependencies is not charged to the first test's 5 s timeout.
import Create from '../create';
import Paywall from '../paywall';
import Editor from '../scripts/[id]';
import Privacy from '../settings/privacy';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockFocus = { cbs: new Set<() => void | (() => void)>() };
const mockFetchPackages = jest.fn();
const mockPurchase = jest.fn();
const mockWipe = jest.fn(() => 0);

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  wipeLocalFiles: () => mockWipe(),
  deleteRecordingFile: jest.fn(),
}));
jest.mock('../../services/purchases', () => ({
  fetchPackages: () => mockFetchPackages(),
  purchase: (...a: unknown[]) => mockPurchase(...a),
  restore: jest.fn(),
  purchasesAvailable: () => false,
  appUserId: async () => null,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useIsFocused: () => true,
    // Runs on mount like a first focus; tests call refocus() to simulate returning to the screen.
    useFocusEffect: (cb: () => void | (() => void)) => {
      mockFocus.cbs.add(cb);
      React.useEffect(cb, [cb]);
    },
    // Header actions render inline so tests can press them.
    Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null },
  };
});

const USAGE_VF_KEY = 'usage.voiceFollowSessions';
const refocus = () => act(async () => mockFocus.cbs.forEach((cb) => void cb()));

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockFocus.cbs.clear();
  useSettings.getState().hydrate({ onboardingDone: true });
});

describe('Editor after Studio', () => {
  it('shows the applied AI draft on return and does not overwrite it with stale text', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Original text' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await screen.findByDisplayValue('Original text');

    // Studio (a modal over the editor) applies a draft directly in storage.
    await mockRepos.scripts.update(s.id, { body: 'AI draft' });
    await refocus();
    const input = await screen.findByDisplayValue('AI draft');

    await fireEvent.changeText(input, 'AI draft, edited');
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe('AI draft, edited'), { timeout: 2000 });
  });

  it('keeps pending local edits when the screen regains focus', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Original text' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await fireEvent.changeText(await screen.findByDisplayValue('Original text'), 'Typed locally');
    await refocus();
    expect(screen.getByDisplayValue('Typed locally')).toBeTruthy();
  });
});

describe('Editor autosave', () => {
  it('keeps an edit whose save failed dirty and saves it on the next flush', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Original text' });
    mockParams.id = s.id;
    const realUpdate = mockRepos.scripts.update.bind(mockRepos.scripts);
    const update = jest.spyOn(mockRepos.scripts, 'update').mockRejectedValueOnce(new Error('disk full')).mockImplementation(realUpdate);
    const view = await renderScreen(<Editor />);
    await fireEvent.changeText(await screen.findByDisplayValue('Original text'), 'Edited once');
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 2000 });
    // Leaving the screen flushes again: the failed edit is retried, not lost.
    view.unmount();
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe('Edited once'), { timeout: 2000 });
  });
});

describe('Editor save when the app leaves the foreground', () => {
  // iOS reports 'inactive' first (app switcher, Control Center, an incoming call), and the app can be
  // killed from the switcher with no 'background' event: the edit is written then, not on the debounce.
  it('saves the body at once when the app becomes inactive, before the autosave debounce', async () => {
    const { AppState } = require('react-native');
    const listeners: ((s: string) => void)[] = [];
    const original = AppState.addEventListener;
    AppState.addEventListener = (type: string, listener: (s: string) => void) => {
      listeners.push(listener);
      return { remove: () => {} };
    };
    try {
      const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Original text' });
      mockParams.id = s.id;
      const view = await renderScreen(<Editor />);
      const input = await screen.findByDisplayValue('Original text');
      jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
      await fireEvent.changeText(input, 'Typed, then app switcher');
      await act(() => jest.advanceTimersByTimeAsync(100));
      expect((await mockRepos.scripts.get(s.id))?.body).toBe('Original text'); // the 600 ms debounce has not fired
      await act(async () => listeners.forEach((l) => l('inactive')));
      await act(() => jest.advanceTimersByTimeAsync(100)); // 200 ms in all: still before the debounce
      expect((await mockRepos.scripts.get(s.id))?.body).toBe('Typed, then app switcher');
      view.unmount();
    } finally {
      jest.useRealTimers();
      AppState.addEventListener = original;
    }
  });
});

describe('Editor auto title', () => {
  it('keeps deriving the title from the first line until the user edits the title', async () => {
    const s = await mockRepos.scripts.create({ title: 'Untitled script', body: '' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await screen.findByTestId('editor-folder-chip'); // loaded
    const body = screen.getByTestId('editor-body');
    await fireEvent.changeText(body, 'H');
    await fireEvent.changeText(body, 'Hello world');
    expect(screen.getByTestId('editor-title').props.value).toBe('Hello world');
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.title).toBe('Hello world'), { timeout: 2000 });

    await fireEvent.changeText(screen.getByTestId('editor-title'), 'My title');
    await fireEvent.changeText(body, 'Hello world, again');
    expect(screen.getByTestId('editor-title').props.value).toBe('My title');
  });

  it('never replaces a title the user chose', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch plan', body: 'Hello' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await fireEvent.changeText(await screen.findByDisplayValue('Hello'), 'Hello there');
    expect(screen.getByTestId('editor-title').props.value).toBe('Launch plan');
  });
});

describe('Editor auto title after Undo and Studio', () => {
  it('re-derives the title when Undo replaces the body', async () => {
    const s = await mockRepos.scripts.create({ title: 'Untitled script', body: '' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await screen.findByTestId('editor-folder-chip'); // loaded
    await fireEvent.changeText(screen.getByTestId('editor-body'), 'Wrong opening line');
    expect(screen.getByTestId('editor-title').props.value).toBe('Wrong opening line');
    await fireEvent.press(screen.getByTestId('editor-undo'));
    expect(screen.getByTestId('editor-body').props.value).toBe('');
    expect(screen.getByTestId('editor-title').props.value).toBe('Untitled script');
    await waitFor(async () => expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'Untitled script', body: '' }), { timeout: 2000 });
  });

  it('re-derives the title when Studio rewrites the first line', async () => {
    const s = await mockRepos.scripts.create({ title: 'Old opening', body: 'Old opening\nThe rest' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await screen.findByDisplayValue('Old opening\nThe rest');
    await mockRepos.scripts.update(s.id, { body: 'New opening\nThe rest' });
    await refocus();
    await screen.findByDisplayValue('New opening\nThe rest');
    expect(screen.getByTestId('editor-title').props.value).toBe('New opening');
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.title).toBe('New opening'), { timeout: 2000 });
  });

  it('follows the first line of a blank script created in another UI language', async () => {
    const { setLanguage } = require('../../localization/i18n');
    const s = await mockRepos.scripts.create({ title: 'Untitled script', body: '' });
    mockParams.id = s.id;
    setLanguage('he');
    try {
      await renderScreen(<Editor />);
      await screen.findByTestId('editor-folder-chip'); // loaded
      await fireEvent.changeText(screen.getByTestId('editor-body'), 'שלום לכולם');
      expect(screen.getByTestId('editor-title').props.value).toBe('שלום לכולם');
      await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.title).toBe('שלום לכולם'), { timeout: 2000 });
    } finally {
      setLanguage('en');
    }
  });
});

describe('Editor redo', () => {
  it('does not throw away text typed after Undo', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Hello');
    await fireEvent.changeText(body, 'Hello world');
    // Let the undo snapshot of "Hello world" happen.
    await act(async () => new Promise((r) => setTimeout(r, 1300)));
    await fireEvent.press(screen.getByTestId('editor-undo'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello');
    const typed = 'Hello there, my long new sentence';
    await fireEvent.changeText(screen.getByTestId('editor-body'), typed);
    // A new edit ends the redo branch, before its undo snapshot exists.
    expect(screen.getByTestId('editor-redo').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('editor-redo'));
    expect(screen.getByTestId('editor-body').props.value).toBe(typed);
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe(typed), { timeout: 2000 });
    await fireEvent.press(screen.getByTestId('editor-undo'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello');
    await fireEvent.press(screen.getByTestId('editor-redo'));
    expect(screen.getByTestId('editor-body').props.value).toBe(typed);
  });
});

describe('Editor template blanks', () => {
  it('counts the [blanks] left and drops the note once they are filled', async () => {
    const s = await mockRepos.scripts.create({ title: 'Quick tip', body: 'Stop [the mistake]. Do [this] instead.' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Stop [the mistake]. Do [this] instead.');
    expect(screen.getByTestId('editor-stats')).toHaveTextContent(/2 \[blanks\] to fill in/);
    await fireEvent.changeText(body, 'Stop guessing. Do [this] instead.');
    expect(screen.getByTestId('editor-stats')).toHaveTextContent(/1 \[blank\] to fill in/);
    await fireEvent.changeText(body, 'Stop guessing. Do this instead.');
    expect(screen.getByTestId('editor-stats')).not.toHaveTextContent(/to fill in/);
  });
});

describe('Editor fit meter', () => {
  it('shows which short-video lengths the script fits at the speaking pace', async () => {
    useSettings.getState().setPrompter({ wpm: 150 });
    // 50 words at 150 wpm = 20 s: over 15, fits 30/60/90.
    const s = await mockRepos.scripts.create({ title: 'T', body: Array.from({ length: 50 }, () => 'word').join(' ') });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    expect(await screen.findByLabelText('Fits a 30-second video, 10 s to spare')).toBeTruthy();
    expect(screen.getByTestId('editor-fit-15-over')).toBeTruthy();
    expect(screen.getByTestId('editor-fit-30-fits')).toBeTruthy();
    // 74 words = 29.6 s: tight for 30.
    await fireEvent.changeText(screen.getByTestId('editor-body'), Array.from({ length: 74 }, () => 'word').join(' '));
    expect(screen.getByTestId('editor-fit-30-tight')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('editor-body'), '');
    expect(screen.queryByTestId('editor-fit')).toBeNull();
  });
});

describe('Editor pause mark', () => {
  it('inserts // at the cursor, and Undo takes it back', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Hello world');
    await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });
    await fireEvent.press(screen.getByTestId('editor-pause'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello // world');
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello // world'), { timeout: 2000 });
    await fireEvent.press(screen.getByTestId('editor-undo'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello world');
  });

  // Code review 2026-12-09 #1: Pause before the script loaded overwrote it with "//".
  it('cannot overwrite the stored script before it has loaded', async () => {
    const s = await mockRepos.scripts.create({ title: 'Keep', body: 'Stored words' });
    mockParams.id = s.id;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const markOpened = mockRepos.scripts.markOpened.bind(mockRepos.scripts);
    jest.spyOn(mockRepos.scripts, 'markOpened').mockImplementation(async (sid: string) => {
      await gate;
      return markOpened(sid);
    });
    await renderScreen(<Editor />);
    expect(screen.getByTestId('editor-pause').props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByTestId('editor-paste').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('editor-pause'));
    await act(async () => new Promise((r) => setTimeout(r, 900)));
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'Keep', body: 'Stored words' });
    await act(async () => release());
    await screen.findByDisplayValue('Stored words');
    expect(screen.getByTestId('editor-pause').props.accessibilityState?.disabled).toBe(false);
    await act(async () => new Promise((r) => setTimeout(r, 900)));
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'Keep', body: 'Stored words' });
  });

  // Code review 2026-12-09 #3: a cursor from the old text put the pause mid-word.
  it('appends at the end after the text was replaced from Studio', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Original text that is fairly long here' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Original text that is fairly long here');
    await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 12, end: 12 } } });
    await mockRepos.scripts.update(s.id, { body: 'AI wrote a different opening' });
    await refocus();
    await screen.findByDisplayValue('AI wrote a different opening');
    await fireEvent.press(screen.getByTestId('editor-pause'));
    expect(screen.getByTestId('editor-body').props.value).toBe('AI wrote a different opening //');
  });

  it('appends at the end after Undo', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Alpha beta gamma delta' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Alpha beta gamma delta');
    await fireEvent.changeText(body, 'Alpha');
    await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } });
    await fireEvent.press(screen.getByTestId('editor-undo'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Alpha beta gamma delta');
    await fireEvent.press(screen.getByTestId('editor-pause'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Alpha beta gamma delta //');
  });

  // Bug hunt: a range selected in the body (e.g. Select All to copy) stayed stored after the body
  // lost focus without a selection event, so Pause replaced that invisible range with "//".
  it('inserts at the end of a range left behind when the body lost focus', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Hello world');
    await fireEvent(body, 'focus');
    await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 0, end: 11 } } });
    await fireEvent(body, 'blur');
    await fireEvent(screen.getByTestId('editor-title'), 'focus');
    await fireEvent.press(screen.getByTestId('editor-pause'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello world //');
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello world //'), { timeout: 2000 });
  });

  it('still replaces a range selected in the focused body', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello big world' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const body = await screen.findByDisplayValue('Hello big world');
    await fireEvent(body, 'focus');
    await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 6, end: 9 } } });
    await fireEvent.press(screen.getByTestId('editor-pause'));
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello // world');
  });

  // Bug hunt: replacing the value from JS sends no selection event back, and iOS keeps the caret at
  // the same distance from the end while Android moves it proportionally, so the next keystroke could
  // land between the two slashes. The screen must push the caret to native after the edit.
  describe('native caret', () => {
    const spySetSelection = () => {
      const setSelection = jest.spyOn(TextInput.prototype, 'setSelection');
      setSelection.mockClear();
      return setSelection;
    };
    afterEach(() => jest.restoreAllMocks());

    it('puts the caret right after the pause mark, once', async () => {
      const setSelection = spySetSelection();
      const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
      mockParams.id = s.id;
      await renderScreen(<Editor />);
      const body = await screen.findByDisplayValue('Hello world');
      await fireEvent(body, 'focus');
      await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });
      await fireEvent.press(screen.getByTestId('editor-pause'));
      expect(screen.getByTestId('editor-body').props.value).toBe('Hello // world');
      // insertPause('Hello world', 5) puts the cursor after "Hello //".
      expect(setSelection.mock.calls).toEqual([[8, 8]]);
      // Typing afterwards does not move the caret again.
      await fireEvent.changeText(screen.getByTestId('editor-body'), 'Hello //x world');
      expect(setSelection).toHaveBeenCalledTimes(1);
    });

    it('puts the caret at the end of the pasted text, and a Pause then goes there', async () => {
      const setSelection = spySetSelection();
      const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello there' });
      mockParams.id = s.id;
      jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('More words');
      await renderScreen(<Editor />);
      const body = await screen.findByDisplayValue('Hello there');
      await fireEvent(body, 'focus');
      await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } });
      await fireEvent.press(screen.getByTestId('editor-paste'));
      const expected = 'Hello there\n\nMore words';
      await waitFor(() => expect(screen.getByTestId('editor-body').props.value).toBe(expected));
      expect(setSelection.mock.calls).toEqual([[expected.length, expected.length]]);
      await fireEvent.press(screen.getByTestId('editor-pause'));
      expect(screen.getByTestId('editor-body').props.value).toBe(`${expected} //`);
      expect(setSelection.mock.calls).toEqual([
        [expected.length, expected.length],
        [expected.length + 3, expected.length + 3],
      ]);
    });

    it('a Pause that leaves the text unchanged does not move the caret on the next keystroke', async () => {
      const setSelection = spySetSelection();
      const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello // world' });
      mockParams.id = s.id;
      await renderScreen(<Editor />);
      const body = await screen.findByDisplayValue('Hello // world');
      await fireEvent(body, 'focus');
      // The existing mark is selected: Pause replaces it with the same mark, so the text stays.
      await fireEvent(body, 'selectionChange', { nativeEvent: { selection: { start: 6, end: 8 } } });
      await fireEvent.press(screen.getByTestId('editor-pause'));
      expect(screen.getByTestId('editor-body').props.value).toBe('Hello // world');
      // The caret goes after the mark right away, as for a Pause that changes the text.
      expect(setSelection.mock.calls).toEqual([[8, 8]]);
      const callsAtPause = setSelection.mock.calls.length;
      // Typing elsewhere afterwards must not pull the caret back to the stale position 8.
      await fireEvent.changeText(screen.getByTestId('editor-body'), 'Hello // world!');
      expect(setSelection.mock.calls.slice(callsAtPause)).not.toContainEqual([8, 8]);
      expect(setSelection).toHaveBeenCalledTimes(callsAtPause);
    });
  });
});

describe('Delete all my data', () => {
  beforeEach(() => jest.requireMock('expo-router').router.dismissTo.mockClear());
  const confirmDelete = async () => {
    await renderScreen(<Privacy />);
    await fireEvent.press(screen.getByLabelText('Delete all my data'));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as { style?: string; onPress?: () => Promise<void> }[];
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
  };

  it('wipes local files and confirms when everything was deleted', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockWipe.mockReturnValueOnce(0);
    await confirmDelete();
    expect(mockWipe).toHaveBeenCalled();
    expect(alert).toHaveBeenLastCalledWith('All data deleted', undefined, OK_BUTTON);
    // Pops back to the Home under Settings (privacyDeleteNavigation.test.tsx checks the real stack).
    expect(jest.requireMock('expo-router').router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('clears the Home "takes recovered" banner count', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { useSession } = require('../../state/session');
    useSession.getState().setRecoveredTakes(['r1']);
    await confirmDelete();
    expect(await mockRepos.recordings.list()).toEqual([]);
    expect(useSession.getState().recoveredTakeIds).toEqual([]);
  });

  it('reports an error and logs it when some files could not be deleted', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockWipe.mockReturnValueOnce(2);
    const { diagnosticsLog } = require('../../services/diagnosticsLog');
    await confirmDelete();
    expect(alert).toHaveBeenLastCalledWith('Something went wrong. Please try again.', undefined, OK_BUTTON);
    expect(diagnosticsLog.entries().map((e: { code: string }) => e.code)).toContain('delete_all_failed');
    // Stays on Privacy so the user can try again.
    expect(jest.requireMock('expo-router').router.dismissTo).not.toHaveBeenCalled();
  });

  it('keeps the free Voice Follow usage counter', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await mockRepos.kv.set(USAGE_VF_KEY, 3);
    await mockRepos.kv.set('settings', { appearance: 'dark' });
    await mockRepos.scripts.create({ title: 'T', body: 'x' });
    await renderScreen(<Privacy />);
    await fireEvent.press(screen.getByLabelText('Delete all my data'));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as { style?: string; onPress?: () => Promise<void> }[];
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
    expect(await mockRepos.kv.get(USAGE_VF_KEY, 0)).toBe(3);
    expect(await mockRepos.kv.get('settings', null)).toBeNull();
    expect(await mockRepos.scripts.list()).toEqual([]);
  });

  it('resets the in-memory first-run flags, test overrides, speaking rate and error log with their KV rows', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { useFirstRun } = require('../../state/firstRun');
    const { useSpeakingRate, SPEAKING_RATE_KEY } = require('../../state/speakingRate');
    const { EMPTY_RATE_HISTORY } = require('../../features/teleprompter/speakingRate');
    await useSpeakingRate.getState().record({ wpm: 168, at: 1, source: 'voice' });
    expect(useSpeakingRate.getState().history).not.toEqual(EMPTY_RATE_HISTORY);
    const { INITIAL_FIRST_RUN, completeMilestone } = require('../../features/onboarding/firstRun');
    const { useDiagnosticsOverrides, DEFAULT_OVERRIDES } = require('../../services/diagnosticsOverrides');
    const { diagnosticsLog } = require('../../services/diagnosticsLog');
    useFirstRun.getState().hydrate({ ...completeMilestone(INITIAL_FIRST_RUN, 'firstExport'), checklistHidden: true });
    await useDiagnosticsOverrides.getState().set({ iosVoiceFollowAudio: 'separate', integrityHeaders: false });
    diagnosticsLog.record('mux', 'mux_failed_ios');
    await waitFor(async () => expect(await mockRepos.kv.get('diagnostics.log.v1', [])).toHaveLength(1));
    await renderScreen(<Privacy />);
    await fireEvent.press(screen.getByLabelText('Delete all my data'));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as { style?: string; onPress?: () => Promise<void> }[];
    await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());

    // Memory matches the now-empty storage: guidance starts over, overrides are back to defaults.
    expect(useFirstRun.getState().flags).toEqual(INITIAL_FIRST_RUN);
    expect(useFirstRun.getState().hydrated).toBe(true);
    const o = useDiagnosticsOverrides.getState();
    expect({ iosVoiceFollowAudio: o.iosVoiceFollowAudio, burnIn: o.burnIn, integrityHeaders: o.integrityHeaders }).toEqual(DEFAULT_OVERRIDES);
    expect(diagnosticsLog.entries()).toEqual([]);
    // The learned pace is forgotten too, so later takes do not write it back.
    expect(useSpeakingRate.getState().history).toEqual(EMPTY_RATE_HISTORY);
    expect(await mockRepos.kv.get(SPEAKING_RATE_KEY, null)).toBeNull();
    // A later change does not resurrect the deleted rows.
    useFirstRun.getState().complete('firstScriptCreated');
    await waitFor(async () => expect(await mockRepos.kv.get('firstRun.firstScriptCreated', false)).toBe(true));
    expect(await mockRepos.kv.get('firstRun.firstExport', null)).toBeNull();
    expect(await mockRepos.kv.get('diagnostics.overrides.v1', null)).toBeNull();
    expect(await mockRepos.kv.get('diagnostics.log.v1', [])).toEqual([]);
  });
});

describe('Paywall', () => {
  it('offers Retry after an offline load failure and shows the plans once it works', async () => {
    const monthly = { identifier: 'm', product: { priceString: '$4.99' } };
    mockFetchPackages.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ monthly, annual: null, lifetime: null });
    await renderScreen(<Paywall />);
    await fireEvent.press(await screen.findByTestId('paywall-retry'));
    expect(await screen.findByLabelText('Monthly, $4.99/month')).toBeTruthy();
    expect(screen.queryByTestId('paywall-unavailable')).toBeNull();
  });

  it('selects an available plan when the offering has no annual package', async () => {
    const monthly = { identifier: 'm', product: { priceString: '$4.99' } };
    mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime: null });
    mockPurchase.mockResolvedValue({ status: 'cancelled' });
    await renderScreen(<Paywall />);
    const option = await screen.findByLabelText('Monthly, $4.99/month');
    expect(option.props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(mockPurchase).toHaveBeenCalledWith(monthly));
  });

  it("shows the selected plan's price and renewal terms next to the button (Guideline 3.1.2)", async () => {
    const monthly = { identifier: 'm', product: { priceString: '$4.99' } };
    const lifetime = { identifier: 'l', product: { priceString: '$59.99' } };
    mockFetchPackages.mockResolvedValue({ monthly, annual: null, lifetime });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    expect(screen.getByTestId('paywall-legal')).toHaveTextContent(/^\$4\.99\/month, charged to your .* Renews automatically/);
    expect(screen.getByTestId('paywall-subscribe')).toHaveTextContent('Subscribe');
    await fireEvent.press(screen.getByLabelText(/^Lifetime/));
    expect(screen.getByTestId('paywall-subscribe')).toHaveTextContent('Buy Lifetime');
    expect(screen.getByTestId('paywall-legal')).toHaveTextContent('$59.99, a one-time payment charged when you confirm. No subscription; nothing renews.');
  });
});

describe('Paywall plan values (from store prices only)', () => {
  const monthly = { identifier: 'm', product: { priceString: '$4.99', price: 4.99, pricePerMonthString: '$4.99' } };
  const annual = { identifier: 'a', product: { priceString: '$29.99', price: 29.99, pricePerMonthString: '$2.49' } };

  it('shows the yearly saving and the monthly equivalent, but legal text keeps the billed price', async () => {
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime: null });
    await renderScreen(<Paywall />);
    // 29.99 vs 12 x 4.99 = 59.88: 49.9% saved, shown rounded down.
    expect(await screen.findByLabelText('Yearly, $29.99/year, Just $2.49/month, billed yearly, Save 49%')).toBeTruthy();
    expect(screen.getByTestId('paywall-legal')).toHaveTextContent(/^\$29\.99\/year, charged to your/);
  });

  it('falls back to "Best value" when there is no monthly price to compare', async () => {
    mockFetchPackages.mockResolvedValue({ monthly: null, annual: { ...annual, product: { ...annual.product, pricePerMonthString: null } }, lifetime: null });
    await renderScreen(<Paywall />);
    expect(await screen.findByLabelText('Yearly, $29.99/year, Best value')).toBeTruthy();
  });

  // Bug hunt: annualSavingsPercent is also null when yearly costs more than (or about) 12 monthly
  // payments; "Best value" on that plan would be a false claim on a purchase screen.
  it.each([
    ['costs more than 12 monthly payments', 4.99, '$4.99', 59.99, '$59.99'],
    ['saves under 5%', 5, '$5.00', 58, '$58.00'],
  ])('shows no badge on Yearly when it %s', async (_case, mPrice, mString, aPrice, aString) => {
    mockFetchPackages.mockResolvedValue({
      monthly: { identifier: 'm', product: { priceString: mString, price: mPrice, pricePerMonthString: mString } },
      annual: { identifier: 'a', product: { priceString: aString, price: aPrice, pricePerMonthString: null } },
      lifetime: null,
    });
    await renderScreen(<Paywall />);
    expect(await screen.findByLabelText(`Yearly, ${aString}/year`)).toBeTruthy();
    expect(screen.queryByText('Best value')).toBeNull();
    expect(screen.queryByText(/^Save \d+%$/)).toBeNull();
  });

  it('still shows the saving when Yearly is clearly cheaper', async () => {
    mockFetchPackages.mockResolvedValue({
      monthly: { identifier: 'm', product: { priceString: '$5.00', price: 5, pricePerMonthString: '$5.00' } },
      annual: { identifier: 'a', product: { priceString: '$40.00', price: 40, pricePerMonthString: null } },
      lifetime: null,
    });
    await renderScreen(<Paywall />);
    // 40 vs 12 x 5 = 60: 33.3% saved, shown rounded down.
    expect(await screen.findByLabelText('Yearly, $40.00/year, Save 33%')).toBeTruthy();
    expect(screen.getByText('Save 33%')).toBeTruthy();
  });

  it('records the purchase funnel without any personal data', async () => {
    const events: unknown[] = [];
    const { setAnalyticsSink } = require('../../services/analytics');
    setAnalyticsSink((e: { name: string }) => events.push(e));
    mockFetchPackages.mockResolvedValue({ monthly, annual, lifetime: null });
    mockPurchase.mockResolvedValue({ status: 'cancelled' });
    await renderScreen(<Paywall />);
    await screen.findByLabelText(/^Yearly/);
    await fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => expect(events).toContainEqual(expect.objectContaining({ name: 'purchase_failed', product: 'annual', reason: 'cancelled' })));
    expect(events).toContainEqual(expect.objectContaining({ name: 'purchase_started', product: 'annual' }));
    setAnalyticsSink(() => {});
  });
});

describe('Builds without the AI service (App Review: nothing that says "not available")', () => {
  it('the paywall does not advertise AI requests', async () => {
    mockFetchPackages.mockResolvedValue({ monthly: { identifier: 'm', product: { priceString: '$4.99' } }, annual: null, lifetime: null });
    await renderScreen(<Paywall />);
    await screen.findByLabelText('Monthly, $4.99/month');
    expect(screen.queryByText(/AI script requests/)).toBeNull();
  });

  it('the create sheet has no "Write with AI"', async () => {
    await renderScreen(<Create />);
    await screen.findByTestId('create-blank');
    expect(screen.queryByTestId('create-ai')).toBeNull();
  });

  it('the editor shows Versions instead of AI, and only when the script has versions', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'x' });
    mockParams.id = s.id;
    const r = await renderScreen(<Editor />);
    await screen.findByDisplayValue('x');
    expect(screen.queryByTestId('editor-ai')).toBeNull();
    await r.unmount();
    await mockRepos.scripts.addVersion(s.id, 'older', 'before_ai');
    await renderScreen(<Editor />);
    expect(await screen.findByLabelText('Versions')).toBeTruthy();
  });
});


describe('Editor for a script that no longer exists', () => {
  it('says so and offers Back (a stale link is not a dead end)', async () => {
    mockParams.id = 'does-not-exist';
    await renderScreen(<Editor />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('editor-not-found-back'));
    expect(require('expo-router').router.back).toHaveBeenCalled();
  });
});
