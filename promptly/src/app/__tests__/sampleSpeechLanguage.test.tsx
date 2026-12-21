/**
 * @jest-environment node
 */
/*
 * The first-run sample is written in the UI language (English when there is no sample for it), but
 * Voice Follow and captions listen in the speech language. On a phone set to Italian the UI is
 * English and the speech language stays it-IT: Prepare says so for the sample and links to Settings,
 * without changing the speech language itself.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { setLanguage, t } from '../../localization/i18n';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();
const mockParams: Record<string, string> = {};

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  mockRepos = await createRepos();
  mockPush.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  useSettings.getState().hydrate({ onboardingDone: true });
});

afterEach(() => setLanguage('en'));

/** Taps Try a sample on Home and returns the setup screen's route params. */
async function trySample(): Promise<Record<string, string>> {
  const Home = require('../index').default;
  await renderScreen(<Home />);
  await fireEvent.press(await screen.findByLabelText(t('home.trySample')));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/prepare\//)));
  const path = String(mockPush.mock.calls.find(([p]) => String(p).startsWith('/prepare/'))![0]);
  const [pathname = '', query = ''] = path.split('?');
  return { id: pathname.replace('/prepare/', ''), ...Object.fromEntries(new URLSearchParams(query)) };
}

const note = (language: string, speech: string) =>
  t('prepare.sampleLanguage', { language, speech, settings: t('settings.title'), speechLanguage: t('settings.speechLanguage') });

async function openPrepare(params: Record<string, string>) {
  Object.assign(mockParams, params);
  const Prepare = require('../prepare/[id]').default;
  await renderScreen(<Prepare />);
  await screen.findByTestId('prepare-start');
}

describe('sample script in another language than speech', () => {
  it('English UI, Italian speech: Prepare says the sample is English and opens Settings', async () => {
    useSettings.setState({ speechLocale: 'it-IT' });
    await openPrepare(await trySample());
    await screen.findByTestId('prepare-sample-language');
    expect(screen.getByText('This sample is in English. Voice Follow and captions listen in it-IT. To match, change it in Settings > Speech language.')).toBeTruthy();
    mockPush.mockClear();
    await fireEvent.press(screen.getByTestId('prepare-sample-speech-language'));
    expect(mockPush).toHaveBeenCalledWith('/settings');
    // The speech language itself is left to the user.
    expect(useSettings.getState().speechLocale).toBe('it-IT');
  });

  it('French UI, Italian speech: names French as the sample language', async () => {
    setLanguage('fr');
    useSettings.setState({ speechLocale: 'it-IT' });
    const params = await trySample();
    expect(params.sampleLang).toBe('fr');
    await openPrepare(params);
    expect(await screen.findByText(note(t('settings.speechLanguageNames.fr'), 'it-IT'))).toBeTruthy();
  });

  it('no note when the speech language matches the sample', async () => {
    useSettings.setState({ speechLocale: 'en-GB' });
    await openPrepare(await trySample());
    expect(screen.queryByTestId('prepare-sample-language')).toBeNull();
  });

  it('no note for a script that is not the sample, even with Italian speech', async () => {
    useSettings.setState({ speechLocale: 'it-IT' });
    const s = await mockRepos.scripts.create({ title: 'Mine', body: 'Ciao a tutti.' });
    await openPrepare({ id: s.id });
    expect(screen.queryByTestId('prepare-sample-language')).toBeNull();
  });

  it('the note goes away once the speech language is changed to match', async () => {
    useSettings.setState({ speechLocale: 'it-IT' });
    await openPrepare(await trySample());
    await screen.findByTestId('prepare-sample-language');
    await act(async () => useSettings.setState({ speechLocale: 'en-US' }));
    expect(screen.queryByTestId('prepare-sample-language')).toBeNull();
  });
});
