/**
 * @jest-environment node
 */
/* First-take guidance: Home checklist, setup hint, take hint. Real SQLite repositories. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { INITIAL_FIRST_RUN, loadFirstRun, type FirstRunFlags } from '../../features/onboarding/firstRun';
import { setAnalyticsSink, type AnalyticsEvent } from '../../services/analytics';
import { useFirstRun } from '../../state/firstRun';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { useSpeakingRate } from '../../state/speakingRate';
import { createRepos, OK_BUTTON, renderScreen } from './testUtils';
import { useAccess } from '../../state/access';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();
const mockParams: Record<string, string> = {};
// Home stays mounted (blurred) under the Take screen; tests flip this to model that.
const mockFocused = { value: true };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
// The real device support (as in the production build: burn-in off) unless a test overrides it.
const mockSupport: { burnIn?: boolean; captions?: boolean } = {};
jest.mock('../../services/deviceSupport', () => {
  const actual = jest.requireActual('../../services/deviceSupport');
  const pick = (v: boolean | undefined, real: () => unknown, reason: string) => () => (v === undefined ? real() : v ? { ok: true } : { ok: false, reason });
  return {
    ...actual,
    support: {
      ...actual.support,
      burnIn: () => pick(mockSupport.burnIn, actual.support.burnIn, 'flag_off')(),
      captions: () => pick(mockSupport.captions, actual.support.captions, 'os_too_old')(),
    },
  };
});
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  deleteRecordingFile: jest.fn(),
  fileSizeAt: () => 1024,
  exportsDir: () => ({}),
  availableBytes: () => Number.MAX_SAFE_INTEGER,
}));
const mockRestore: { can: boolean; run: jest.Mock; pending: Promise<unknown> | null } = { can: false, run: jest.fn(), pending: null };
jest.mock('../../features/recording/finalizeTake', () => ({
  canRestoreAudio: () => mockRestore.can,
  restoreTakeAudio: (...a: unknown[]) => mockRestore.run(...a),
  pendingRestore: () => mockRestore.pending,
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, _e: string, initial: unknown) => initial,
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  // A screen's focus: from a provider when two screens are stacked in one test, else mockFocused.
  const Focus = React.createContext(null);
  const useIsFocused = () => React.useContext(Focus) ?? mockFocused.value;
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    // As in expo-router: runs on focus, and on a callback change only while focused. A screen covered
    // by another one does not reload when its load deps change; it reloads once it is focused again.
    useFocusEffect: (cb: () => void | (() => void)) => {
      const focused = useIsFocused();
      React.useEffect(() => (focused ? cb() : undefined), [cb, focused]);
    },
    useIsFocused,
    MockFocus: Focus,
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});
// Every checklist Home renders, so a test can tell what each frame showed, not only the last one.
const mockViews: { current: string; celebrate: boolean }[] = [];
jest.mock('../../features/onboarding/FirstRunChecklist', () => {
  const React = jest.requireActual('react');
  const actual = jest.requireActual('../../features/onboarding/FirstRunChecklist');
  return {
    FirstRunChecklist: (p: { view: { current: string; celebrate: boolean } }) => {
      mockViews.push({ current: p.view.current, celebrate: p.view.celebrate });
      return React.createElement(actual.FirstRunChecklist, p);
    },
  };
});

let events: AnalyticsEvent[] = [];

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  delete mockSupport.burnIn;
  delete mockSupport.captions;
  mockRepos = await createRepos();
  mockPush.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockFocused.value = true;
  mockViews.length = 0;
  useSettings.getState().hydrate({ onboardingDone: true });
  useSpeakingRate.getState().reset();
  useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
  events = [];
  setAnalyticsSink((e) => events.push(e));
});

const firstRunSteps = () => events.filter((e) => e.name === 'first_run_step').map((e) => (e as { step: string }).step);
const persisted = (): Promise<FirstRunFlags> => loadFirstRun(mockRepos.kv);
const addTake = (scriptId: string | null = null) =>
  mockRepos.recordings.add({ scriptId, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });

describe('Home first-video checklist', () => {
  it('starts at "Write or paste" with one primary action', async () => {
    const Home = require('../index').default;
    await renderScreen(<Home />);
    expect(await screen.findByText('Your first video in 3 steps')).toBeTruthy();
    expect(screen.getByLabelText('Step 1 of 3: Write or paste, current step').props.accessibilityState).toMatchObject({ selected: true, checked: false });
    expect(screen.getAllByTestId('first-run-action')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('first-run-action'));
    expect(mockPush).toHaveBeenCalledWith('/create');
  });

  it('moves to Record once a script exists and opens its setup', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    expect(await screen.findByLabelText('Step 2 of 3: Record, current step')).toBeTruthy();
    expect(screen.getByLabelText('Step 1 of 3: Write or paste, done')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Record your first take'));
    expect(mockPush).toHaveBeenCalledWith(`/prepare/${s.id}`);
    await waitFor(async () => expect((await persisted()).firstScriptCreated).toBe(true));
    // Caught up from the library, not done now: marked without analytics.
    expect(firstRunSteps()).toEqual([]);
  });

  it('celebrates the first take and points at Export, then disappears after the first export', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
    const take = await addTake(s.id);
    const Home = require('../index').default;
    const r = await renderScreen(<Home />);
    expect(await screen.findByText('Your first take is ready')).toBeTruthy();
    expect(screen.getByLabelText('Step 3 of 3: Export, current step')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open your take'));
    expect(mockPush).toHaveBeenCalledWith(`/take/${take.id}`);
    await r.unmount();

    useFirstRun.getState().complete('firstExport');
    await renderScreen(<Home />);
    // The title shows twice since B113: on the recent script and on its take.
    await screen.findAllByText('Launch');
    expect(screen.queryByTestId('first-run-checklist')).toBeNull();
    expect(firstRunSteps()).toEqual(['exported']);
  });

  it('goes back to Record, without the celebration, after the only take was deleted', async () => {
    // The take was recorded (milestone set), then deleted from the Take screen or Takes.
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    expect(await screen.findByLabelText('Step 2 of 3: Record, current step')).toBeTruthy();
    expect(screen.queryByText('Your first take is ready')).toBeNull();
    expect(screen.queryByText('Nice work. Export it to save or share.')).toBeNull();
    expect(screen.getByText('Your first video in 3 steps')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Record your first take'));
    expect(mockPush).toHaveBeenCalledWith(`/prepare/${s.id}`);
    expect(mockPush).not.toHaveBeenCalledWith('/takes');
    // The milestone stays: nothing is tracked or unset.
    expect(useFirstRun.getState().flags.firstTakeRecorded).toBe(true);
    expect(firstRunSteps()).toEqual([]);
  });

  describe('back on Home, the first frame already matches the takes (no stale step while it reloads)', () => {
    const settle = () => act(() => new Promise((res) => setTimeout(res, 20)));

    it('celebrates on the first frame back from the first take marked while Home was covered', async () => {
      const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
      const Home = require('../index').default;
      let refocus = () => {};
      const Harness = () => {
        const [, setTick] = require('react').useState(0);
        refocus = () => setTick((n: number) => n + 1);
        return <Home />;
      };
      await renderScreen(<Harness />);
      await screen.findByLabelText('Step 2 of 3: Record, current step');
      mockFocused.value = false;
      await act(async () => refocus());
      // The first take is saved and the Take screen marks it while Home sits underneath.
      await addTake(s.id);
      await act(async () => useFirstRun.getState().complete('firstTakeRecorded'));
      await settle();

      mockViews.length = 0;
      mockFocused.value = true;
      await act(async () => refocus());
      await settle();
      expect(mockViews.length).toBeGreaterThan(0);
      expect(mockViews.filter((v) => !v.celebrate || v.current !== 'export')).toEqual([]);
      expect(screen.getByText('Your first take is ready')).toBeTruthy();
    });

    // The save bumps takesVersion and Home reloads while covered; reconciling then would mark the first
    // take silently before the Take screen does, and its first_run step would never be tracked.
    it('does not reconcile while covered: the first take saved under Home is still tracked by the Take screen', async () => {
      const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
      const Home = require('../index').default;
      let refocus = () => {};
      const Harness = () => {
        const [, setTick] = require('react').useState(0);
        refocus = () => setTick((n: number) => n + 1);
        return <Home />;
      };
      await renderScreen(<Harness />);
      await screen.findByLabelText('Step 2 of 3: Record, current step');
      const before = firstRunSteps();
      mockFocused.value = false;
      await act(async () => refocus());
      await addTake(s.id);
      await act(async () => useSession.getState().takesChanged());
      await settle();
      expect(useFirstRun.getState().flags.firstTakeRecorded).toBe(false);
      await act(async () => useFirstRun.getState().complete('firstTakeRecorded'));
      expect(firstRunSteps().slice(before.length)).toEqual(['take_recorded']);
    });

    it('shows Record on the first frame back from Takes after the only take was deleted there', async () => {
      const { Alert } = require('react-native');
      const { MockFocus } = require('expo-router');
      const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
      await addTake(s.id);
      useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
      const Home = require('../index').default;
      const Takes = require('../takes').default;
      // Home stays mounted under Takes, the way the stack keeps it.
      let openTakes = (_open: boolean) => {};
      const Harness = () => {
        const [takesOpen, setTakesOpen] = require('react').useState(false);
        openTakes = setTakesOpen;
        return (
          <>
            <MockFocus.Provider value={!takesOpen}>
              <Home />
            </MockFocus.Provider>
            {takesOpen ? (
              <MockFocus.Provider value>
                <Takes />
              </MockFocus.Provider>
            ) : null}
          </>
        );
      };
      await renderScreen(<Harness />);
      await screen.findByText('Your first take is ready');
      await act(async () => openTakes(true));
      await screen.findByTestId('takes-item');

      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      try {
        await fireEvent.press(screen.getByTestId('takes-manage'));
        await fireEvent.press(screen.getByTestId('takes-item-delete'));
        const buttons = alert.mock.calls[0]![2] as { style?: string; onPress?: () => Promise<void> }[];
        await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress?.());
      } finally {
        alert.mockRestore();
      }
      await waitFor(() => expect(screen.queryAllByTestId('takes-item')).toHaveLength(0));
      await settle();

      // Back on Home.
      mockViews.length = 0;
      await act(async () => openTakes(false));
      await settle();
      expect(mockViews.length).toBeGreaterThan(0);
      expect(mockViews.filter((v) => v.celebrate || v.current !== 'record')).toEqual([]);
      expect(screen.getByLabelText('Step 2 of 3: Record, current step')).toBeTruthy();
      expect(useFirstRun.getState().flags.firstTakeRecorded).toBe(true);
    });
  });

  describe('reconcile counts only scripts with content (a blank one left untouched is not "written")', () => {
    // Let the focus load and the reconcile effect run before reading the flags.
    const settle = async () => {
      await screen.findByText('Your first video in 3 steps');
      await new Promise((r) => setTimeout(r, 20));
    };

    it('an empty untitled script (Create › Blank, then Back to Home) does not tick "Write"', async () => {
      await mockRepos.scripts.create({ title: 'Untitled script', body: '' });
      const Home = require('../index').default;
      await renderScreen(<Home />);
      await settle();
      expect(screen.getByLabelText('Step 1 of 3: Write or paste, current step')).toBeTruthy();
      expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
      expect((await persisted()).firstScriptCreated).toBe(false);
    });

    it('an empty script left over from an earlier launch (untitled in another language) does not tick "Write"', async () => {
      const s = await mockRepos.scripts.create({ title: 'תסריט ללא שם', body: '   \n' });
      await mockRepos.scripts.markOpened(s.id);
      const Home = require('../index').default;
      await renderScreen(<Home />);
      await settle();
      expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
      expect((await persisted()).firstScriptCreated).toBe(false);
    });

    it('a script with a body ticks "Write"', async () => {
      await mockRepos.scripts.create({ title: 'Untitled script', body: '' });
      await mockRepos.scripts.create({ title: 'Hello there.', body: 'Hello there.' });
      const Home = require('../index').default;
      await renderScreen(<Home />);
      await waitFor(async () => expect((await persisted()).firstScriptCreated).toBe(true));
    });

    it('an empty script with a title the user typed ticks "Write"', async () => {
      await mockRepos.scripts.create({ title: 'Launch day', body: '' });
      const Home = require('../index').default;
      await renderScreen(<Home />);
      await waitFor(async () => expect((await persisted()).firstScriptCreated).toBe(true));
    });
  });

  it('reconcile marks pre-existing scripts and takes silently; only real-time completions are tracked', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
    await addTake(s.id);
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await screen.findByText('Your first take is ready');
    await waitFor(async () => expect(await persisted()).toMatchObject({ firstScriptCreated: true, firstTakeRecorded: true }));
    expect(firstRunSteps()).toEqual([]);
    useFirstRun.getState().complete('firstExport');
    expect(firstRunSteps()).toEqual(['exported']);
  });

  describe('celebration announcement (VoiceOver)', () => {
    let said: jest.SpyInstance;
    let os: string;
    beforeEach(() => {
      const { AccessibilityInfo, Platform } = require('react-native');
      os = Platform.OS;
      Platform.OS = 'ios';
      said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
      // An earlier test's spy may still be installed: only this test's announcements count.
      said.mockClear();
    });
    afterEach(() => {
      said.mockRestore();
      require('react-native').Platform.OS = os;
    });

    it('stays quiet while Home is blurred under the Take screen, then announces on return', async () => {
      const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
      const Home = require('../index').default;
      // Re-renders Home the way a focus change does in the navigator.
      let refocus = () => {};
      const Harness = () => {
        const [, setTick] = require('react').useState(0);
        refocus = () => setTick((n: number) => n + 1);
        return <Home />;
      };
      await renderScreen(<Harness />);
      await screen.findByLabelText('Step 2 of 3: Record, current step');
      // Record, then the Take screen covers Home (still mounted underneath).
      mockFocused.value = false;
      await act(async () => refocus());
      // The Take screen loads the first take while Home is still mounted underneath.
      await addTake(s.id);
      useFirstRun.getState().complete('firstTakeRecorded');
      expect(await screen.findByText('Your first take is ready')).toBeTruthy();
      await new Promise((res) => setTimeout(res, 20));
      expect(said).not.toHaveBeenCalledWith('Your first take is ready');

      // Back on Home: the card is in view, so the celebration is announced once.
      mockFocused.value = true;
      await act(async () => refocus());
      await waitFor(() => expect(said).toHaveBeenCalledWith('Your first take is ready'));
      expect(said.mock.calls.filter(([m]) => m === 'Your first take is ready')).toHaveLength(1);

      // Later visits away and back (the flag stays set until the first export) do not repeat it.
      mockFocused.value = false;
      await act(async () => refocus());
      mockFocused.value = true;
      await act(async () => refocus());
      await new Promise((res) => setTimeout(res, 20));
      expect(said.mock.calls.filter(([m]) => m === 'Your first take is ready')).toHaveLength(1);
    });

    it('announces right away when the first take is marked while Home is focused', async () => {
      const s = await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
      const Home = require('../index').default;
      await renderScreen(<Home />);
      await screen.findByLabelText('Step 2 of 3: Record, current step');
      // The milestone is marked once the take is in the library (the Take screen shows it).
      await addTake(s.id);
      useFirstRun.getState().complete('firstTakeRecorded');
      await waitFor(() => expect(said).toHaveBeenCalledWith('Your first take is ready'));
    });
  });

  it('Hide removes the checklist for good', async () => {
    const Home = require('../index').default;
    const r = await renderScreen(<Home />);
    await fireEvent.press(await screen.findByLabelText('Hide'));
    expect(screen.queryByTestId('first-run-checklist')).toBeNull();
    await waitFor(async () => expect((await persisted()).checklistHidden).toBe(true));
    expect(firstRunSteps()).toEqual(['checklist_hidden']);
    await r.unmount();

    // Next launch: flags come back from storage, the checklist stays hidden even as steps complete.
    useFirstRun.getState().hydrate(await persisted());
    await mockRepos.scripts.create({ title: 'Launch', body: 'We are live.' });
    await renderScreen(<Home />);
    await screen.findByText('Launch');
    expect(screen.queryByTestId('first-run-checklist')).toBeNull();
  });

  it('shows nothing before the flags are hydrated', async () => {
    useFirstRun.getState().reset();
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await screen.findByText('Your first video starts here');
    expect(screen.queryByTestId('first-run-checklist')).toBeNull();
  });
});

describe('Setup first-visit tip', () => {
  it('shows once, sets Timed for the first take, and never returns', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    useSettings.getState().setPrompter({ mode: 'manual' });
    const Prepare = require('../prepare/[id]').default;
    const r = await renderScreen(<Prepare />);
    const tip = await screen.findByTestId('setup-tip');
    expect(tip).toBeTruthy();
    expect(screen.getByText(/Read from the highlighted line/)).toBeTruthy();
    expect(screen.getByText('Prefer hands-free? Try Voice Follow free for 10 takes.')).toBeTruthy();
    expect(useSettings.getState().prompter.mode).toBe('timed');
    await waitFor(async () => expect((await persisted()).setupTipSeen).toBe(true));
    // The camera stays one tap away; the tip does not block it.
    await fireEvent.press(screen.getByLabelText('Open camera'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${s.id}?mode=timed`);
    await r.unmount();

    await renderScreen(<Prepare />);
    await screen.findByText('150 words/min');
    expect(screen.queryByTestId('setup-tip')).toBeNull();
  });

  it('dismisses inline with a labeled 48pt button', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    const dismiss = await screen.findByTestId('setup-tip-dismiss');
    expect(dismiss.props.accessibilityLabel).toBe('Dismiss tip');
    expect(dismiss.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ width: 48, height: 48 })]));
    expect(screen.getByText(/Read from the highlighted line/).props.accessibilityLiveRegion).toBe('polite');
    await fireEvent.press(dismiss);
    expect(screen.queryByTestId('setup-tip')).toBeNull();
    expect(firstRunSteps()).toEqual(['setup_tip_dismissed']);
  });

  it('does not show after the first take', async () => {
    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    await screen.findByText('150 words/min');
    expect(screen.queryByTestId('setup-tip')).toBeNull();
  });
});

describe('Take screen tip', () => {
  it('marks the first take, points at captions, then at Export', async () => {
    const take = await addTake();
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    const r = await renderScreen(<Take />);
    expect(await screen.findByText(/Next: tap Add captions/)).toBeTruthy();
    await waitFor(async () => expect((await persisted()).firstTakeRecorded).toBe(true));
    expect(firstRunSteps()).toEqual(['script_created', 'take_recorded']);
    await r.unmount();

    await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hello' }] as never, 'clean');
    await renderScreen(<Take />);
    expect(await screen.findByText('Looks good? Tap Export to save or share it.')).toBeTruthy();
  });

  it('never renders after dismissal or after the first export', async () => {
    const take = await addTake();
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    const r = await renderScreen(<Take />);
    await fireEvent.press(await screen.findByTestId('take-tip-dismiss'));
    expect(screen.queryByTestId('take-tip')).toBeNull();
    expect(firstRunSteps()).toContain('take_tip_dismissed');
    await r.unmount();
    const r2 = await renderScreen(<Take />);
    await screen.findByTestId('take-export');
    expect(screen.queryByTestId('take-tip')).toBeNull();
    await r2.unmount();

    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true, firstExport: true });
    await renderScreen(<Take />);
    await screen.findByTestId('take-export');
    expect(screen.queryByTestId('take-tip')).toBeNull();
  });
});

// VoiceOver ignores live regions: a saved-take warning must be announced, and the first-take tip
// (announced on its own) must not be spoken in its place.
describe('Take screen warnings for VoiceOver', () => {
  const NO_AUDIO = 'Saved without sound: the audio could not be added to this video.';
  const STORAGE_FULL = 'Recording stopped because your device is almost out of storage. Your take was saved.';
  const INTERRUPTED = 'Recording was interrupted. Everything up to that point was saved.';
  const TIP = /^Next: tap Add captions/;
  let said: jest.SpyInstance;
  let os: string;
  beforeEach(() => {
    const { AccessibilityInfo, Platform } = require('react-native');
    os = Platform.OS;
    Platform.OS = 'ios';
    said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // An earlier test's spy may still be installed: only this test's announcements count.
    said.mockClear();
  });
  afterEach(() => {
    require('react-native').Platform.OS = os;
    said.mockRestore();
  });
  const spoken = () => said.mock.calls.map(([m]) => String(m));

  it('announces "Saved without sound" instead of the tip', async () => {
    const take = await addTake();
    mockParams.id = take.id;
    mockParams.audioIssue = '1';
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await screen.findByTestId('take-tip');
    await waitFor(() => expect(spoken()).toContain(NO_AUDIO));
    expect(spoken().some((m) => TIP.test(m))).toBe(false);
  });

  it('announces a take saved without sound earlier (no params)', async () => {
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await screen.findByTestId('take-tip');
    await waitFor(() => expect(spoken()).toContain(NO_AUDIO));
    expect(spoken().some((m) => TIP.test(m))).toBe(false);
  });

  it.each([
    ['storage_full', STORAGE_FULL],
    ['interrupted', INTERRUPTED],
  ])('announces the %s notice instead of the tip', async (notice, text) => {
    const take = await addTake();
    mockParams.id = take.id;
    mockParams.notice = notice;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await screen.findByTestId('take-tip');
    await waitFor(() => expect(spoken()).toContain(text));
    expect(spoken().some((m) => TIP.test(m))).toBe(false);
  });

  it('keeps the tip quiet after the warning goes away, so it does not talk over "Sound restored"', async () => {
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    mockRestore.can = true;
    mockRestore.run.mockImplementation(async () => {
      await mockRepos.recordings.replaceWithMerged(take.id, 'take_av.mp4');
      return { fileName: 'take_av.mp4' };
    });
    try {
      const Take = require('../take/[id]').default;
      await renderScreen(<Take />);
      await fireEvent.press(await screen.findByTestId('take-restore-sound'));
      await waitFor(() => expect(screen.queryByTestId('take-restore-sound')).toBeNull());
      await screen.findByTestId('take-tip');
      expect(spoken()).toContain('Sound restored');
      expect(spoken().some((m) => TIP.test(m))).toBe(false);
    } finally {
      mockRestore.can = false;
      mockRestore.run.mockReset();
    }
  });

  it('still announces the tip when there is no warning', async () => {
    const take = await addTake();
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await screen.findByTestId('take-tip');
    await waitFor(() => expect(spoken().some((m) => TIP.test(m))).toBe(true));
  });
});

// Launch build review 2026-12-13: the production build exports captions only as an SRT file.
describe('Take screen in the launch build', () => {
  it('does not promise captions in the exported video when burn-in is off', async () => {
    const take = await addTake();
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    const r = await renderScreen(<Take />);
    const tip = await screen.findByTestId('take-tip');
    expect(tip).toHaveTextContent(/SRT/);
    expect(tip).not.toHaveTextContent(/sound off/);
    await r.unmount();

    await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hello' }] as never, 'clean');
    await renderScreen(<Take />);
    expect(await screen.findByTestId('take-captions-preview-only')).toHaveTextContent('Captions are a preview here. The exported video has no captions; share the SRT file from Export.');
  });

  it('keeps today\'s tip and no preview note when burn-in works', async () => {
    mockSupport.burnIn = true;
    const take = await addTake();
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    const r = await renderScreen(<Take />);
    expect(await screen.findByText('Next: tap Add captions so people can follow with the sound off, then tap Export.')).toBeTruthy();
    await r.unmount();
    await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hello' }] as never, 'clean');
    await renderScreen(<Take />);
    await screen.findByTestId('take-export');
    expect(screen.queryByTestId('take-captions-preview-only')).toBeNull();
  });

  it('previews a Pro style saved earlier as the neutral style when burn-in is off', async () => {
    const take = await addTake();
    await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 5000, text: 'Hello' }] as never, 'bold');
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    const r = await renderScreen(<Take />);
    expect(await screen.findByText('Hello', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('HELLO', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
    // With burn-in the saved style is what the export draws, so the preview keeps it (uppercase Creator Bold).
    mockSupport.burnIn = true;
    await renderScreen(<Take />);
    expect(await screen.findByText('HELLO', { includeHiddenElements: true })).toBeTruthy();
  });

  // Bug hunt: deleting every cue and saving stores [], and the take still said "Edit captions".
  it('labels the button Add captions after every cue was deleted and saved', async () => {
    mockSupport.burnIn = true;
    mockSupport.captions = true;
    const take = await addTake();
    await mockRepos.recordings.saveCaptions(take.id, [], 'bold');
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    expect(await screen.findByTestId('take-captions')).toHaveTextContent(/Add captions/);
    expect(screen.queryByText('Edit captions')).toBeNull();
    expect(screen.queryByTestId('take-captions-preview-only')).toBeNull();
  });

  // Bug hunt: captions stored with every text cleared still counted as captions on the take.
  it('treats captions saved with blank text as no captions', async () => {
    mockSupport.captions = true;
    const take = await addTake();
    await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: ' ' }], 'clean');
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    expect(await screen.findByTestId('take-captions')).toHaveTextContent(/Add captions/);
    expect(screen.queryByText('Edit captions')).toBeNull();
    // Burn-in is off here: real captions would add the preview-only note.
    expect(screen.queryByTestId('take-captions-preview-only')).toBeNull();
    // The tip still points at captions, not at Export.
    expect(await screen.findByText(/Next: tap Add captions/)).toBeTruthy();
  });

  it('hides Add captions and points at Export where captions are unsupported', async () => {
    mockSupport.captions = false;
    const take = await addTake();
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    expect(await screen.findByText('Looks good? Tap Export to save or share it.')).toBeTruthy();
    expect(screen.queryByTestId('take-captions')).toBeNull();
    expect(screen.getByTestId('take-export')).toBeTruthy();
  });
});

describe('Setup screen Pro teaser', () => {
  it('does not advertise display and recording options that no plan gates', async () => {
    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    await screen.findByText('150 words/min');
    expect(screen.queryByText('Advanced display and recording options')).toBeNull();
  });
});

describe('Take screen states', () => {
  it('says a missing take no longer exists instead of a blank screen', async () => {
    mockParams.id = 'gone';
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    expect(await screen.findByText('This take no longer exists.')).toBeTruthy();
    expect(screen.getByTestId('take-not-found-back')).toBeTruthy();
  });

  it('offers Retake only while the script still exists', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'x' });
    const take = await addTake(s.id);
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    const r = await renderScreen(<Take />);
    expect(await screen.findByTestId('take-retake')).toBeTruthy();
    await r.unmount();
    await mockRepos.scripts.remove(s.id);
    await renderScreen(<Take />);
    await screen.findByTestId('take-export');
    expect(screen.queryByTestId('take-retake')).toBeNull();
  });

  it('reports a failed delete and stays on the take', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const take = await addTake();
    mockParams.id = take.id;
    jest.spyOn(mockRepos.recordings, 'remove').mockRejectedValueOnce(new Error('disk I/O'));
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await fireEvent.press(await screen.findByTestId('take-delete'));
    const buttons = alert.mock.calls[0]![2] as { style?: string; onPress?: () => Promise<void> }[];
    await buttons.find((b) => b.style === 'destructive')!.onPress!();
    expect(alert).toHaveBeenLastCalledWith('Something went wrong. Please try again.', undefined, OK_BUTTON);
    expect(require('expo-router').router.back).not.toHaveBeenCalled();
  });
});

describe('Take screen: Restore sound', () => {
  afterEach(() => {
    mockRestore.can = false;
    mockRestore.pending = null;
    mockRestore.run.mockReset();
    jest.restoreAllMocks();
  });

  it('offers Restore sound for a take saved without sound when its audio was kept, then reloads', async () => {
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    mockRestore.can = true;
    mockRestore.run.mockImplementation(async () => {
      await mockRepos.recordings.replaceWithMerged(take.id, 'take_av.mp4');
      return { fileName: 'take_av.mp4' };
    });
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await fireEvent.press(await screen.findByTestId('take-restore-sound'));
    expect(mockRestore.run).toHaveBeenCalledWith(expect.objectContaining({ id: take.id, fileName: 'take.mp4' }));
    await waitFor(() => expect(screen.queryByTestId('take-restore-sound')).toBeNull());
    expect((await mockRepos.recordings.get(take.id))?.audioMissing).toBe(false);
  });

  it('reopened while the merge still runs: shows Restoring, then the real result, with no false failure', async () => {
    const { Alert, AccessibilityInfo } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The preset's mock keeps an earlier test's announcements: only this test's count.
    said.mockClear();
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    mockRestore.can = true;
    let finish: () => void = () => {};
    // Started from this take before the user went Back; still merging when the screen opens again.
    mockRestore.pending = new Promise((res) => {
      finish = async () => {
        await mockRepos.recordings.replaceWithMerged(take.id, 'take_av.mp4');
        res({ fileName: 'take_av.mp4' });
      };
    });
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    const button = await screen.findByTestId('take-restore-sound');
    await waitFor(() => expect(screen.getByText('Restoring sound…')).toBeTruthy());
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('take-export').props.accessibilityState).toMatchObject({ disabled: true });
    finish();
    await waitFor(() => expect(screen.queryByTestId('take-restore-sound')).toBeNull());
    expect(said.mock.calls.filter(([m]) => m === 'Sound restored')).toHaveLength(1);
    expect(alert).not.toHaveBeenCalled();
    expect(mockRestore.run).not.toHaveBeenCalled();
  });

  it('a stale screen whose restore already finished in the background shows it restored instead of a failure', async () => {
    const { Alert, AccessibilityInfo } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The preset's mock keeps an earlier test's announcements: only this test's count.
    said.mockClear();
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    mockRestore.can = true;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    const button = await screen.findByTestId('take-restore-sound');
    // The earlier merge completes after this screen loaded the old row; its kept audio is gone now.
    await mockRepos.recordings.replaceWithMerged(take.id, 'take_av.mp4');
    mockRestore.run.mockResolvedValue({ error: 'no_audio' });
    await fireEvent.press(button);
    await waitFor(() => expect(screen.queryByTestId('take-restore-sound')).toBeNull());
    expect(said.mock.calls.filter(([m]) => m === 'Sound restored')).toHaveLength(1);
    expect(alert).not.toHaveBeenCalled();
    expect((await mockRepos.recordings.get(take.id))?.fileName).toBe('take_av.mp4');
  });

  it('still says so when the merge really failed (the take still lacks sound)', async () => {
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    mockRestore.can = true;
    mockRestore.run.mockResolvedValue({ error: 'failed' });
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await fireEvent.press(await screen.findByTestId('take-restore-sound'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('The sound couldn’t be added. Your video and its sound recording are both kept. Try again.', undefined, OK_BUTTON));
    expect(screen.getByTestId('take-restore-sound')).toBeTruthy();
  });

  it('does not offer it when no audio was kept', async () => {
    const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    mockParams.id = take.id;
    const Take = require('../take/[id]').default;
    await renderScreen(<Take />);
    await screen.findByTestId('take-export');
    expect(screen.queryByTestId('take-restore-sound')).toBeNull();
  });
});
