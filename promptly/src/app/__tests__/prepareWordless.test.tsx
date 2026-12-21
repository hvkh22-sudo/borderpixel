/**
 * @jest-environment node
 */
/*
 * A script with no words to read (only emoji, symbols, punctuation or `//` pause marks) is treated
 * like an empty one before recording: countWords is 0, so Timed mode had nothing to time (it never
 * scrolled and never reached the end) and Prepare's estimate read 0:00. Prepare shows the
 * "write your script" state instead of Start, and the editor's Record says so without opening
 * Prepare (whose Write script button would otherwise stack a second editor on the first).
 * Real storage (node:sqlite).
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { useSettings } from '../../state/settings';
import { useSpeakingRate } from '../../state/speakingRate';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null },
  };
});

const EMPTY_MESSAGE = 'Add some text to your script first.';
const WORDLESS = [
  ['emoji only', '🎉🎉🎉\n👋❤️👨‍👩‍👧'],
  ['pause marks only', '// // //'],
  ['punctuation and symbols only', '... !!! — ★ → ?'],
] as const;

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockPush.mockClear();
  mockReplace.mockClear();
  useSettings.getState().reset();
  useSettings.getState().hydrate({ onboardingDone: true });
  useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
  useSpeakingRate.getState().reset();
});
afterEach(() => jest.restoreAllMocks());

async function openPrepare(body: string) {
  const s = await mockRepos.scripts.create({ title: 'T', body });
  mockParams.id = s.id;
  const Prepare = require('../prepare/[id]').default;
  await renderScreen(<Prepare />);
  return s.id;
}

describe('Prepare with a script that has no words', () => {
  it.each(WORDLESS)('%s: shows the write-your-script state and no Start', async (_name, body) => {
    const id = await openPrepare(body);
    expect(await screen.findByText(EMPTY_MESSAGE)).toBeTruthy();
    expect(screen.queryByTestId('prepare-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('prepare-empty-edit'));
    expect(mockReplace).toHaveBeenCalledWith(`/scripts/${id}`);
  });

  it('a script with one word among the emoji can still be recorded', async () => {
    await openPrepare('🎉 Hi 🎉');
    expect(await screen.findByTestId('prepare-start')).toBeTruthy();
    expect(screen.queryByText(EMPTY_MESSAGE)).toBeNull();
  });
});

describe('the editor Record button with a script that has no words', () => {
  it('says to add text and does not open Prepare', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const s = await mockRepos.scripts.create({ title: 'T', body: WORDLESS[0][1] });
    mockParams.id = s.id;
    const Editor = require('../scripts/[id]').default;
    await renderScreen(<Editor />);
    await fireEvent.press(await screen.findByTestId('editor-record'));
    expect(alert).toHaveBeenCalledWith(EMPTY_MESSAGE, undefined, expect.anything());
    expect(mockPush).not.toHaveBeenCalledWith(`/prepare/${s.id}`);
  });
});
