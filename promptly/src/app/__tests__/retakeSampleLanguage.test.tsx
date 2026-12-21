/**
 * @jest-environment node
 */
/*
 * Retake against Expo Router's real stack (not a mocked router). Try a sample opens Prepare with
 * ?sampleLang when the sample's language differs from the speech language, and Prepare explains it.
 * Record replaces itself with Take, and Retake returns with dismissTo('/prepare/<id>'): expo-router
 * pops to the Prepare route and replaces its params with {id}, dropping ?sampleLang. The note must
 * still be there on that second visit, the one after Voice Follow listened in the wrong language.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Pressable, Text } from 'react-native';

import { t } from '../../localization/i18n';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';
import { ThemeProvider } from '../../theme/ThemeProvider';
import Home from '../index';
import Prepare from '../prepare/[id]';
import Take from '../take/[id]';
import { createRepos } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/micCheck', () => ({ ...jest.requireActual('../../services/micCheck'), whenMicReleased: () => Promise.resolve() }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  deleteRecordingFile: jest.fn(),
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, status: 'readyToPlay', play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), useEvent: (_p: unknown, _e: string, initial: unknown) => initial }));

function Layout() {
  return (
    <GestureHandlerRootView>
      <ThemeProvider>
        <Stack />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/** Stands in for the camera: saves a take of the script and replaces itself with Take, as Record does. */
function Record() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const finish = async () => {
    const take = await mockRepos.recordings.add({ scriptId: id, fileName: 'take.mp4', durationMs: 5000, width: 1080, height: 1920, status: 'ready' });
    router.replace(`/take/${take.id}`);
  };
  return (
    <Pressable accessibilityRole="button" testID="record-finish" onPress={() => void finish()}>
      <Text>Stop</Text>
    </Pressable>
  );
}

const routes = {
  _layout: { default: Layout, unstable_settings: { initialRouteName: 'index' } },
  index: Home,
  'prepare/[id]': Prepare,
  'record/[id]': Record,
  'take/[id]': Take,
};

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  mockRepos = await createRepos();
  useSettings.getState().hydrate({ onboardingDone: true });
  useSettings.setState({ speechLocale: 'it-IT', prompter: { ...useSettings.getState().prompter, mode: 'timed' } });
});

/** From Prepare: record a take, then tap Retake on the take screen and wait for Prepare again. */
async function recordAndRetake() {
  await fireEvent.press(await screen.findByTestId('prepare-start'));
  await fireEvent.press(await screen.findByTestId('record-finish'));
  await fireEvent.press(await screen.findByTestId('take-retake'));
  await screen.findByTestId('prepare-start');
}

describe('Retake from a take of the sample', () => {
  it('keeps the sample-language note on Prepare after Record and Retake', async () => {
    const r = await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(await screen.findByLabelText(t('home.trySample')));
    await screen.findByTestId('prepare-sample-language');
    expect(r.getSearchParams()).toMatchObject({ sampleLang: 'en' });

    await recordAndRetake();
    // dismissTo popped back to the Prepare route without its ?sampleLang.
    expect(r.getPathname()).toMatch(/^\/prepare\//);
    await waitFor(() => expect(screen.getByTestId('prepare-sample-language')).toBeTruthy());
  });

  it('shows no note on Retake for a script that is not the sample', async () => {
    const s = await mockRepos.scripts.create({ title: 'Mine', body: 'Ciao a tutti.' });
    await renderRouter(routes, { initialUrl: '/' });
    await act(() => router.push(`/prepare/${s.id}`));
    await screen.findByTestId('prepare-start');
    expect(screen.queryByTestId('prepare-sample-language')).toBeNull();

    await recordAndRetake();
    expect(screen.queryByTestId('prepare-sample-language')).toBeNull();
  });
});
