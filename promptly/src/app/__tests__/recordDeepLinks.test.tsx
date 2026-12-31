/**
 * @jest-environment node
 */
/*
 * Deep links (camfident://paywall, camfident://record/<id>, ...) that arrive while Record is open,
 * against Expo Router's real stack. VisionCamera is a fake whose recorder finishes on stop, and the
 * take's finalize step is held open by the test so a link can land while the take is being saved.
 *
 * Links go through Expo Router's own URL listener (the app's +native-intent module), the path an
 * opened camfident:// link takes.
 *
 * Before the fix a screen a link pushed over Record while its take was finalizing was replaced by
 * the take (router.replace acts on the top route), leaving Record mounted underneath, its camera on.
 *
 * A link to record/<other id> pushes a new Record (expo-router 58 does not reuse the open one); those
 * tests pin that the new screen shows its own script. A param change on the mounted screen itself
 * is covered in record.test.tsx ("Record: script loading").
 */
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Text } from 'react-native';

import type { FinalizeInput, FinalizeResult } from '../../features/recording/finalizeTake';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { preparePlaybackAudio } from '../../services/playbackAudio';
import { useAccess } from '../../state/access';
import { useSettings } from '../../state/settings';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { createRepos } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

/** Finalize calls the test resolves by hand. */
const mockFinalize: { pending: { input: FinalizeInput; resolve: (r: FinalizeResult) => void }[] } = { pending: [] };
/** Every isActive value the camera was rendered with. */
const mockCam = { isActive: [] as boolean[] };
/** Expo Router's listener for incoming URLs (what an opened camfident:// link calls). */
let urlListener: ((url: string) => void) | null = null;
/** Expo Router reads incoming URLs through the app's +native-intent module. */
const nativeIntent = {
  legacy_subscribe: (listener: (url: string) => void) => {
    urlListener = listener;
    return () => {
      urlListener = null;
    };
  },
};
/** A deep link arriving while the app is open, as Expo Router receives it. */
const openLink = (path: string) => act(async () => urlListener!(path));

jest.mock('expo-router/react-navigation', () => jest.requireActual('expo-router/react-navigation'));
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  availableBytes: () => 50 * 1024 ** 3,
  fileSizeAt: () => 5000,
  recordingPathFor: (name: string) => `/docs/recordings/${name}`,
}));
jest.mock('../../features/recording/finalizeTake', () => ({
  ...jest.requireActual('../../features/recording/finalizeTake'),
  finalizeTake: (input: FinalizeInput) => new Promise<FinalizeResult>((resolve) => mockFinalize.pending.push({ input, resolve })),
}));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
const mockSetAudioMode = jest.fn(() => Promise.resolve());
jest.mock('expo-audio', () => ({ setAudioModeAsync: (...a: []) => mockSetAudioMode(...a) }));
jest.mock('react-native-vision-camera', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const granted = { hasPermission: true, canRequestPermission: false, requestPermission: async () => true };
  return {
    Camera: (props: { isActive: boolean; onStarted?: () => void }) => {
      mockCam.isActive.push(props.isActive);
      const onStarted = React.useRef(props.onStarted);
      React.useEffect(() => onStarted.current?.(), []);
      return React.createElement(View, { testID: 'camera' });
    },
    useCameraPermission: () => granted,
    useMicrophonePermission: () => granted,
    VisionCamera: {
      createVideoOutput: () => ({
        createRecorder: async (settings: { filePath: string }) => {
          let finished: ((path: string, reason: string) => void) | null = null;
          return {
            startRecording: async (onFinished: (path: string, reason: string) => void) => {
              finished = onFinished;
            },
            // The native recorder reports "finished" asynchronously after stop resolves.
            stopRecording: async () => void Promise.resolve().then(() => finished?.(settings.filePath, 'stopped')),
          };
        },
      }),
    },
  };
});
// The real Teleprompter animates with Reanimated; a stand-in shows which script Record is prompting.
jest.mock('../../features/teleprompter/Teleprompter', () => {
  const React = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return {
    Teleprompter: React.forwardRef(function MockTeleprompter(props: { script: string }, ref: unknown) {
      React.useImperativeHandle(ref, () => ({ restart: () => {}, jumpToChar: () => {}, nudgeLines: () => {} }));
      return React.createElement(RNText, { testID: 'prompter' }, props.script);
    }),
  };
});

// Load (and, on a cold Jest cache, transform) the screen once, outside the tests' time budget.
beforeAll(() => {
  require('../record/[id]');
}, 60_000);

beforeEach(async () => {
  mockRepos = await createRepos();
  mockFinalize.pending = [];
  mockCam.isActive = [];
  mockSetAudioMode.mockClear();
  useSettings.getState().reset();
  useSettings.getState().hydrate({ onboardingDone: true });
  useSettings.getState().setPrompter({ countdownSec: 0, mode: 'timed' });
  useAccess.setState({ access: FREE_ACCESS, usage: { voiceFollowSessionsUsed: 0 }, loaded: true });
});

function Layout() {
  return (
    <GestureHandlerRootView>
      <ThemeProvider>
        <Stack />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function TakeStub() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // As the take screen does.
  useFocusEffect(preparePlaybackAudio);
  return <Text testID="take-screen">{`take:${id}`}</Text>;
}

function routes() {
  return {
    _layout: { default: Layout, unstable_settings: { initialRouteName: 'index' } },
    index: () => <Text>Home</Text>,
    'record/[id]': require('../record/[id]').default,
    'take/[id]': TakeStub,
    paywall: () => <Text testID="paywall-screen">Paywall</Text>,
    'settings/index': () => <Text testID="settings-screen">Settings</Text>,
    '+native-intent': nativeIntent,
  };
}

type NavRoute = { name: string; params?: Record<string, unknown>; state?: NavState };
type NavState = { routes: NavRoute[] };
/** Routes of the app's Stack (the router state wraps it in a '__root' route). */
const stackRoutes = (r: { getRouterState(): unknown }) => (r.getRouterState() as NavState | undefined)?.routes[0]?.state?.routes ?? [];
const stackRouteNames = (r: { getRouterState(): unknown }) => stackRoutes(r).map((x) => x.name);

async function openRecord(body = 'Hello and welcome to the channel.') {
  const s = await mockRepos.scripts.create({ title: 'T', body });
  const r = await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push(`/record/${s.id}`));
  await screen.findByTestId('prompter');
  return { r, s };
}

/** Starts a take and stops it; the take is left finalizing (the test resolves it). */
async function recordTakeUntilFinalizing() {
  await fireEvent.press(screen.getByTestId('record-button'));
  await screen.findByTestId('record-timer');
  await fireEvent.press(screen.getByTestId('record-button'));
  await waitFor(() => expect(mockFinalize.pending).toHaveLength(1));
}

it('keeps a screen a link opened while the take was saving, with the take under it instead of Record', async () => {
  const { r, s } = await openRecord();
  await recordTakeUntilFinalizing();
  expect(mockFinalize.pending[0]!.input.scriptId).toBe(s.id);

  // A deep link (camfident://paywall) lands while the take is being written.
  await openLink('/paywall');
  expect(stackRouteNames(r)).toEqual(['index', 'record/[id]', 'paywall']);

  await act(async () => mockFinalize.pending[0]!.resolve({ recordingId: 'rec1', audioMergeFailed: false }));

  // Record's own route became the take; the paywall the link opened stays on top.
  await waitFor(() => expect(stackRouteNames(r)).toEqual(['index', 'take/[id]', 'paywall']));
  expect(stackRoutes(r)[1]!.params).toMatchObject({ id: 'rec1' });
  expect(screen.getByTestId('paywall-screen')).toBeTruthy();
  expect(screen.queryByTestId('record-button')).toBeNull();

  // Closing the paywall shows the take that was just saved.
  await act(async () => router.back());
  expect(stackRouteNames(r)).toEqual(['index', 'take/[id]']);
  expect(screen.getByTestId('take-screen')).toHaveTextContent('take:rec1');
});

it('replaces Record with the take as before when nothing covered it', async () => {
  const { r } = await openRecord();
  await recordTakeUntilFinalizing();
  await act(async () => mockFinalize.pending[0]!.resolve({ recordingId: 'rec1', audioMergeFailed: true }));

  await waitFor(() => expect(stackRouteNames(r)).toEqual(['index', 'take/[id]']));
  expect(stackRoutes(r)[1]!.params).toMatchObject({ id: 'rec1', audioIssue: '1' });
  expect(screen.getByTestId('take-screen')).toHaveTextContent('take:rec1');
  // Record let go of the audio session before the take screen asked for playback.
  expect(mockSetAudioMode).toHaveBeenCalledWith({ allowsRecording: false, playsInSilentMode: true });
});

it('turns the camera off while another screen covers Record before a take, and back on after', async () => {
  const { r } = await openRecord();
  expect(mockCam.isActive.at(-1)).toBe(true);

  await openLink('/settings');
  expect(stackRouteNames(r)).toEqual(['index', 'record/[id]', 'settings/index']);
  await waitFor(() => expect(mockCam.isActive.at(-1)).toBe(false));

  await act(async () => router.back());
  await waitFor(() => expect(mockCam.isActive.at(-1)).toBe(true));
  expect(screen.getByTestId('record-button')).toBeTruthy();
});

it('keeps the camera on for a take that is running when another screen covers Record', async () => {
  await openRecord();
  await fireEvent.press(screen.getByTestId('record-button'));
  await screen.findByTestId('record-timer');

  await openLink('/settings');
  // Rendered again while covered (focus changed), still active: the take keeps recording.
  expect(mockCam.isActive.at(-1)).toBe(true);
  expect(mockFinalize.pending).toHaveLength(0);
});

it('shows the new script when a link opens another script on the Record screen that is open', async () => {
  const s = await mockRepos.scripts.create({ title: 'B', body: 'The second script, the one that exists.' });
  const r = await renderRouter(routes(), { initialUrl: '/' });

  // A stale link: that script was deleted.
  await act(async () => router.push('/record/deleted-script'));
  expect(await screen.findByText('This item no longer exists.')).toBeTruthy();

  // A valid link to another script arrives while that Record screen is open.
  await openLink(`/record/${s.id}`);
  expect(await screen.findByTestId('prompter')).toHaveTextContent('The second script, the one that exists.');
  expect(screen.queryByText('This item no longer exists.')).toBeNull();
  expect(stackRouteNames(r)).toEqual(['index', 'record/[id]', 'record/[id]']);
});

it('does not keep showing the previous script after a link to another script', async () => {
  const a = await mockRepos.scripts.create({ title: 'A', body: 'First script text.' });
  const b = await mockRepos.scripts.create({ title: 'B', body: 'Second script text.' });
  await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push(`/record/${a.id}`));
  expect(await screen.findByTestId('prompter')).toHaveTextContent('First script text.');

  await openLink(`/record/${b.id}`);
  await waitFor(() => expect(screen.getByTestId('prompter')).toHaveTextContent('Second script text.'));

  // A link to a script that no longer exists, after a valid one: not found, not the old text.
  await openLink('/record/deleted-script');
  expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
  expect(screen.queryByTestId('prompter')).toBeNull();
});
