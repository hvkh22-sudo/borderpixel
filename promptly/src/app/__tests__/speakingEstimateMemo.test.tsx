/**
 * @jest-environment node
 */
/*
 * The duration estimates on Home and Prepare read the whole script body (word count and pause marks):
 * at 20,000 words that is a long pass. Home works it out once per recent script per load or pace
 * change, not twice per script on every render (focus and blur re-render it); Prepare counts the body
 * once per script, not again on every stepper tap.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { formatDuration } from '../../localization/i18n';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { useSpeakingRate } from '../../state/speakingRate';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
// Home's focus state, changed from the test (a focus or blur re-renders Home without new data).
const mockFocus = { value: true, listeners: new Set<() => void>() };
function setFocused(value: boolean) {
  mockFocus.value = value;
  mockFocus.listeners.forEach((l) => l());
}

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useIsFocused: () =>
      React.useSyncExternalStore(
        (l: () => void) => {
          mockFocus.listeners.add(l);
          return () => mockFocus.listeners.delete(l);
        },
        () => mockFocus.value,
      ),
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

const text = require('../../features/voice-follow/text');
const marks = require('../../features/teleprompter/marks');

const words = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `word${from + i}`).join(' ');

beforeEach(async () => {
  jest.restoreAllMocks();
  mockRepos = await createRepos();
  mockFocus.value = true;
  useSession.setState({ recoveredTakeIds: [] });
  useSpeakingRate.getState().reset();
  useSettings.getState().hydrate({ onboardingDone: true });
});

describe('Home', () => {
  const BODIES = [words(40), `${words(80, 100)} // ${words(20, 300)}`, words(150, 500)];

  async function openHome() {
    for (const [i, body] of BODIES.entries()) await mockRepos.scripts.create({ title: `Script ${i}`, body });
    const estimate = jest.spyOn(text, 'estimateSpeakingSeconds');
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await waitFor(() => expect(screen.getAllByTestId('home-script-item')).toHaveLength(3));
    return estimate;
  }

  /** Each recent script's label and caption, as Home showed them before the estimate was memoized. */
  function expectEstimates(wpm: number) {
    const shown = screen.getAllByTestId('home-script-item').map((el) => el.props.accessibilityLabel as string);
    const expected = [...BODIES].reverse().map((body, i) => `Script ${2 - i}, ~${formatDuration(text.estimateSpeakingSeconds(body, wpm))}`);
    expect([...shown].sort()).toEqual([...expected].sort());
    for (const label of expected) expect(screen.getByText(label.slice(label.indexOf('~')))).toBeTruthy();
  }

  it('estimates each recent script once per load, for the label and the caption alike', async () => {
    const estimate = await openHome();
    expect(estimate).toHaveBeenCalledTimes(3);
    estimate.mockClear();
    expectEstimates(150);
  });

  it('does not estimate again on a focus-only re-render', async () => {
    const estimate = await openHome();
    estimate.mockClear();
    await act(async () => setFocused(false));
    await act(async () => setFocused(true));
    expect(estimate).not.toHaveBeenCalled();
  });

  it('estimates again once when the data reloads or the pace changes', async () => {
    const estimate = await openHome();
    estimate.mockClear();
    await act(async () => useSession.getState().scriptsChanged());
    await waitFor(() => expect(estimate).toHaveBeenCalledTimes(3));
    estimate.mockClear();

    const now = Date.now();
    await act(async () =>
      useSpeakingRate.setState({
        history: { version: 1, samples: [100, 100, 100].map((wpm, i) => ({ wpm, at: now - i, source: 'timed' as const })) },
      }),
    );
    expect(estimate).toHaveBeenCalledTimes(3);
    estimate.mockClear();
    expectEstimates(100);
  });
});

describe('Prepare', () => {
  const BODY = `${words(60)} // ${words(30, 100)}`;

  it('counts the script once, not again on each stepper tap', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: BODY });
    mockParams.id = s.id;
    useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
    const hintAt = (wpm: number) => `About ${formatDuration(text.estimateSpeakingSeconds(BODY, wpm))} at this speed`;
    const expected150 = hintAt(150);
    const expected160 = hintAt(160);
    const estimate = jest.spyOn(text, 'estimateSpeakingSeconds');
    const countWords = jest.spyOn(text, 'countWords');
    const countPauses = jest.spyOn(marks, 'countPauses');
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText(expected150)).toBeTruthy();
    estimate.mockClear();
    countWords.mockClear();
    countPauses.mockClear();

    await fireEvent.press(screen.getByLabelText('Speed +'));
    expect(await screen.findByText(expected160)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Text size +'));
    expect(screen.getByText(expected160)).toBeTruthy();
    expect(estimate).not.toHaveBeenCalled();
    expect(countWords).not.toHaveBeenCalled();
    expect(countPauses).not.toHaveBeenCalled();
  });
});
