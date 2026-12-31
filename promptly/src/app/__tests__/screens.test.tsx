/**
 * @jest-environment node
 */
/* Render smoke tests for the main screens with real storage (node:sqlite). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, Linking, Platform } from 'react-native';

import { useSettings } from '../../state/settings';
import { SPEAKING_RATE_KEY, useSpeakingRate } from '../../state/speakingRate';
import { createRepos, renderScreen } from './testUtils';
import { useAccess } from '../../state/access';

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
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  useAccess.setState({ loaded: true });
  mockRepos = await createRepos();
  mockPush.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  useSettings.getState().hydrate({ onboardingDone: true });
  useSpeakingRate.getState().reset();
});

describe('Home', () => {
  it('shows the welcome screen itself on first run, with no navigation', async () => {
    useSettings.getState().hydrate({ onboardingDone: false });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    expect(screen.getByTestId('onboarding-start')).toBeTruthy();
    expect(screen.queryByTestId('home-create')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('shows the empty state and creates a sample script', async () => {
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await screen.findByText('Your first video starts here');
    await fireEvent.press(screen.getByLabelText('Try a sample script'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/prepare\/id\d+$/)));
    expect((await mockRepos.scripts.list()).length).toBe(1);
  });

  it('a double tap on Try a sample script creates one script and opens one setup screen', async () => {
    mockPush.mockClear();
    const Home = require('../index').default;
    await renderScreen(<Home />);
    const button = await screen.findByLabelText('Try a sample script');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/prepare\//)));
    await new Promise((r) => setTimeout(r, 50));
    expect((await mockRepos.scripts.list()).length).toBe(1);
    expect(mockPush.mock.calls.filter(([p]) => String(p).startsWith('/prepare/'))).toHaveLength(1);
  });

  it('says so and offers Retry when the library cannot be read (instead of an empty Home)', async () => {
    const list = jest.spyOn(mockRepos.scripts, 'list').mockRejectedValueOnce(new Error('SQLITE_IOERR'));
    await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await fireEvent.press(await screen.findByTestId('home-load-retry'));
    expect(await screen.findByText('Launch day')).toBeTruthy();
    expect(screen.queryByTestId('home-load-retry')).toBeNull();
    list.mockRestore();
  });

  it('lists recent scripts', async () => {
    await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    expect(await screen.findByText('Launch day')).toBeTruthy();
  });

  it('records a recent script in one tap, beside its card (not for an empty script)', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch day', body: 'We are live today.' });
    await mockRepos.scripts.create({ title: 'Empty', body: '  ' });
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await screen.findByText('Launch day');
    expect(screen.getAllByTestId('home-script-record')).toHaveLength(1);
    mockPush.mockClear();
    await fireEvent.press(screen.getByLabelText('Record “Launch day”'));
    expect(mockPush).toHaveBeenCalledWith(`/prepare/${s.id}`);
  });
});

describe('Library', () => {
  it('filters by search text', async () => {
    await mockRepos.scripts.create({ title: 'Morning routine', body: 'wake up' });
    await mockRepos.scripts.create({ title: 'Camera tips', body: 'use light' });
    const Library = require('../scripts/index').default;
    await renderScreen(<Library />);
    await screen.findByText('Morning routine');
    await fireEvent.changeText(screen.getByLabelText('Search scripts'), 'camera');
    await waitFor(() => expect(screen.queryByText('Morning routine')).toBeNull());
    expect(screen.getByText('Camera tips')).toBeTruthy();
  });
});

describe('Editor', () => {
  it('loads a script and autosaves edits', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    const Editor = require('../scripts/[id]').default;
    await renderScreen(<Editor />);
    const input = await screen.findByDisplayValue('Hello there');
    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there, creators'), { timeout: 2000 });
    expect(screen.getByText(/3 words/)).toBeTruthy();
  });

  it('counts a single word in the singular', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello' });
    mockParams.id = s.id;
    const Editor = require('../scripts/[id]').default;
    await renderScreen(<Editor />);
    await screen.findByDisplayValue('Hello');
    expect(screen.getByTestId('editor-stats')).toHaveTextContent(/^1 word · ~/);
  });

  it('keeps the word count and duration current while typing (stats are computed from a deferred copy)', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello' });
    mockParams.id = s.id;
    const Editor = require('../scripts/[id]').default;
    await renderScreen(<Editor />);
    const input = await screen.findByDisplayValue('Hello');
    const stats = () => screen.getByTestId('editor-stats');
    expect(stats()).toHaveTextContent(/^1 word · ~1s/);
    const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
    await fireEvent.changeText(input, long);
    // The text box shows the new text at once; the stats follow once React renders the deferred value.
    expect(screen.getByTestId('editor-body').props.value).toBe(long);
    await waitFor(() => expect(stats()).toHaveTextContent(/^300 words · ~2m 0s/));
    expect(screen.getByTestId('editor-fit')).toBeTruthy();
    await fireEvent.changeText(input, `${long} // done`);
    await waitFor(() => expect(stats()).toHaveTextContent(/^301 words · ~2m 1s/));
    await fireEvent.changeText(input, '');
    await waitFor(() => expect(stats()).toHaveTextContent(/^0 words · ~0s/));
    expect(screen.queryByTestId('editor-fit')).toBeNull();
  });
});

describe('Paywall', () => {
  it('renders without store configuration and explains purchases are unavailable', async () => {
    const Paywall = require('../paywall').default;
    await renderScreen(<Paywall />);
    expect(screen.getByText('Camfident Pro')).toBeTruthy();
    expect(await screen.findByText('Purchases aren’t available right now. Please try again later.')).toBeTruthy();
  });
});

describe('Settings', () => {
  it('changes appearance', async () => {
    const Settings = require('../settings/index').default;
    await renderScreen(<Settings />);
    await fireEvent.press(screen.getByLabelText('Dark'));
    expect(useSettings.getState().appearance).toBe('dark');
  });

  // A raw tag ("fr-FR") was the first, selected row and screen readers spelled it out letter by letter.
  it.each([
    ['fr', 'fr-FR', 'Français (France)'],
    ['es', 'es-ES', 'Español (España)'],
    ['de', 'de-DE', 'Deutsch (Deutschland)'],
    ['pt', 'pt-BR', 'Português (Brasil)'],
    ['ar', 'ar-SA', 'العربية (المملكة العربية السعودية)'],
    ['fr', 'fr-CA', 'Français (CA)'],
    ['en', 'en-NZ', 'English (NZ)'],
    ['es', 'es-419', 'Español'],
  ])('names the speech language for a %s UI with speech locale %s', async (lang, tag, name) => {
    const { setLanguage } = require('../../localization/i18n');
    setLanguage(lang);
    try {
      useSettings.getState().hydrate({ onboardingDone: true, speechLocale: tag });
      const Settings = require('../settings/index').default;
      await renderScreen(<Settings />);
      expect(screen.getByTestId(`settings-speech-${tag}`).props.accessibilityLabel).toBe(name);
      expect(screen.queryByLabelText(tag)).toBeNull();
    } finally {
      setLanguage('en');
    }
  });
});

describe('Prepare', () => {
  it('renders the prompter preview and changes speed', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'One two three four five six seven eight nine ten.' });
    mockParams.id = s.id;
    useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText('150 words/min')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Speed +'));
    expect(useSettings.getState().prompter.wpm).toBe(160);
  });

  it('shows the line height with the UI language decimal separator', async () => {
    const { setLanguage } = require('../../localization/i18n');
    setLanguage('de');
    try {
      useSettings.getState().setPrompter({ lineHeight: 1.35 });
      const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
      mockParams.id = s.id;
      const Prepare = require('../prepare/[id]').default;
      await renderScreen(<Prepare />);
      expect(await screen.findByText('1,35')).toBeTruthy();
      expect(screen.queryByText('1.35')).toBeNull();
    } finally {
      setLanguage('en');
    }
  });

  it('explains the reading position in the direction its % moves (higher % = lower on screen)', async () => {
    // readingLine is the distance from the top of the viewport, so "+" moves the line down, away from the lens.
    useSettings.getState().setPrompter({ readingLine: 0.3 });
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText('Lower % = nearer the top, closer to the lens')).toBeTruthy();
    expect(screen.getByText('30%')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Reading position −'));
    expect(useSettings.getState().prompter.readingLine).toBe(0.28);
  });

  it('offers Voice Follow as a free trial and opens the camera with the chosen mode', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    await fireEvent.press(await screen.findByLabelText('Voice Follow, PRO'));
    expect(screen.getByText('10 free Voice Follow takes left')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open camera'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${s.id}?mode=voice`);
  });

  // Android's speech permission is RECORD_AUDIO alone: there is no speech recognition setting to name.
  it.each([
    ['ios', 'Voice Follow needs speech recognition and microphone access. Allow them in Settings, or scroll by hand.'],
    ['android', 'Voice Follow needs microphone access. Allow it in Settings, or scroll by hand.'],
  ] as const)('%s, speech recognition blocked: says so before opening the camera and offers Settings or Timed scrolling', async (os, copy) => {
    const platform = jest.replaceProperty(Platform, 'OS', os);
    // Supported whatever the platform facts say (Android also needs the native media module).
    const vfSupport = jest.spyOn(require('../../services/deviceSupport').support, 'voiceFollow').mockReturnValue({ ok: true });
    const { ExpoSpeechRecognitionModule } = require('expo-speech-recognition');
    const perms = jest.spyOn(ExpoSpeechRecognitionModule, 'getPermissionsAsync').mockResolvedValue({ granted: false, canAskAgain: false });
    // A truly blocked permission: the request answers denied without showing a prompt.
    const request = jest.fn(() => Promise.resolve({ granted: false, canAskAgain: false }));
    ExpoSpeechRecognitionModule.requestPermissionsAsync = request;
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    try {
      useSettings.getState().setPrompter({ mode: 'voice' });
      const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
      mockParams.id = s.id;
      const Prepare = require('../prepare/[id]').default;
      await renderScreen(<Prepare />);
      await fireEvent.press(await screen.findByLabelText('Open camera'));
      await waitFor(() => expect(alert).toHaveBeenCalled());
      expect(request).toHaveBeenCalledTimes(1);
      expect(mockPush).not.toHaveBeenCalledWith(`/record/${s.id}?mode=voice`);
      const [title, message, buttons] = alert.mock.calls[0]!;
      expect(title).toBe('Voice Follow');
      expect(message).toBe(copy);
      const byText = (text: string) => buttons!.find((b) => b.text === text)!;
      expect(buttons!.map((b) => b.text)).toEqual(['Open Settings', 'Use Timed scrolling', 'Cancel']);
      await act(async () => byText('Open Settings').onPress!());
      expect(openSettings).toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      await act(async () => byText('Use Timed scrolling').onPress!());
      expect(mockPush).toHaveBeenCalledWith(`/record/${s.id}?mode=timed`);
      expect(useSettings.getState().prompter.mode).toBe('timed');
    } finally {
      perms.mockRestore();
      delete ExpoSpeechRecognitionModule.requestPermissionsAsync;
      alert.mockRestore();
      openSettings.mockRestore();
      platform.restore();
      vfSupport.mockRestore();
    }
  });

  it('does not downgrade Voice Follow or show the paywall before purchases have loaded', async () => {
    // A subscriber whose purchases have not loaded yet, with the free trial used up on this device.
    useAccess.setState({ loaded: false, usage: { voiceFollowSessionsUsed: 99 } });
    useSettings.setState({ prompter: { ...useSettings.getState().prompter, mode: 'voice' } });
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    await fireEvent.press(await screen.findByLabelText('Open camera'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${s.id}?mode=voice`);
    expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('/paywall'));
    useAccess.setState({ usage: { voiceFollowSessionsUsed: 0 } });
  });
});

describe('Prepare presets', () => {
  it('applies a preset, shows it as active, and turns Custom after a manual change', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
    mockParams.id = s.id;
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText('Custom settings')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('YouTube'));
    expect(useSettings.getState().camera).toMatchObject({ orientation: 'landscape', resolution: '1080p', fps: 30 });
    expect(screen.getByLabelText('YouTube').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByText('Custom settings')).toBeNull();

    await fireEvent.press(screen.getByLabelText('TikTok / Reels / Shorts'));
    expect(useSettings.getState().camera).toMatchObject({ orientation: 'portrait', fps: 30 });
    expect(useSettings.getState().prompter.readingLine).toBe(0.18);
    expect(useSettings.getState().captionPosition).toBe('lower');

    await fireEvent.press(screen.getByLabelText('Talking head 60 fps'));
    expect(useSettings.getState().camera.fps).toBe(60);

    // A custom change still works and the setup becomes Custom.
    await fireEvent.press(screen.getByLabelText('720p'));
    expect(useSettings.getState().camera.resolution).toBe('720p');
    expect(screen.getByText('Custom settings')).toBeTruthy();
    expect(screen.getByLabelText('Talking head 60 fps').props.accessibilityState).toMatchObject({ selected: false });
  });
});

describe('Learned speaking rate', () => {
  it('suggests the creator’s pace in Timed mode with one-tap “Use my pace”', async () => {
    await useSpeakingRate.getState().record({ wpm: 168, at: 1, source: 'voice' });
    await useSpeakingRate.getState().record({ wpm: 172, at: 2, source: 'timed' });
    expect((await mockRepos.kv.get<{ samples: unknown[] }>(SPEAKING_RATE_KEY, { samples: [] })).samples).toHaveLength(2);
    const s = await mockRepos.scripts.create({ title: 'T', body: 'One two three four five six seven eight nine ten.' });
    mockParams.id = s.id;
    useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
    const Prepare = require('../prepare/[id]').default;
    await renderScreen(<Prepare />);
    expect(await screen.findByText(/Your pace: \d+ words\/min$/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Use my pace'));
    expect(useSettings.getState().prompter.wpm).toBe(170);
    expect(screen.getByText(/Your pace: \d+ words\/min · in use/)).toBeTruthy();
    expect(screen.queryByLabelText('Use my pace')).toBeNull();
  });

  it('shows nothing before enough takes, and duration estimates use the learned pace', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: Array.from({ length: 200 }, () => 'word').join(' ') });
    mockParams.id = s.id;
    useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
    const Prepare = require('../prepare/[id]').default;
    const r = await renderScreen(<Prepare />);
    await screen.findByText('150 words/min');
    expect(screen.queryByLabelText('Use my pace')).toBeNull();
    await r.unmount();

    const Editor = require('../scripts/[id]').default;
    const e = await renderScreen(<Editor />);
    expect(await screen.findByText(/200 words · ~1m 20s/)).toBeTruthy(); // default 150 wpm
    await e.unmount();
    await useSpeakingRate.getState().record({ wpm: 200, at: 1, source: 'voice' });
    await useSpeakingRate.getState().record({ wpm: 200, at: 2, source: 'voice' });
    await renderScreen(<Editor />);
    expect(await screen.findByText(/200 words · ~1m 0s/)).toBeTruthy();
  });
});

describe('Studio', () => {
  it('without the AI service is version history only, with nothing saying "not available"', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'current' });
    await mockRepos.scripts.addVersion(s.id, 'older text', 'before_ai');
    mockParams.scriptId = s.id;
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    expect(await screen.findByText(/Before AI changes/)).toBeTruthy();
    expect(screen.queryByText(/isn’t available/)).toBeNull();
    expect(screen.queryByText(/before_ai/)).toBeNull();
    await fireEvent.press(await screen.findByLabelText('Restore'));
    await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.body).toBe('older text'));
  });
});

describe('Takes', () => {
  it('shows empty state, then a take', async () => {
    const Takes = require('../takes').default;
    const r = await renderScreen(<Takes />);
    expect(await screen.findByText('No takes yet')).toBeTruthy();
    await r.unmount();
    await mockRepos.recordings.add({ scriptId: null, fileName: 'a.mp4', durationMs: 65_000, width: null, height: null, status: 'ready' });
    await renderScreen(<Takes />);
    expect(await screen.findByText(/1:05/)).toBeTruthy();
  });
});

describe('Subscription', () => {
  it('shows the free plan and an upgrade path', async () => {
    const Subscription = require('../settings/subscription').default;
    await renderScreen(<Subscription />);
    expect(screen.getByText('Free plan')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('See Pro plans'));
    expect(mockPush).toHaveBeenCalledWith('/paywall');
  });
});

/**
 * Accessibility audit: every pressable host element on the main screens exposes a role and a name
 * (accessibilityLabel or visible text), so screen-reader users hear what each control does.
 */
describe('Accessibility audit', () => {
  type Node = { type: unknown; props: Record<string, unknown>; children: (Node | string)[] };
  const textOf = (n: Node | string): string =>
    typeof n === 'string' ? n : [n.props.accessibilityLabel as string | undefined, ...n.children.map(textOf)].filter(Boolean).join(' ');
  function unnamedControls(): string[] {
    const bad: string[] = [];
    let controls = 0;
    const visit = (n: Node | string) => {
      if (typeof n === 'string') return;
      const hidden = n.props.accessibilityElementsHidden || n.props.importantForAccessibility === 'no-hide-descendants';
      if (hidden) return;
      const pressable = typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false;
      if (pressable) {
        controls++;
        const name = ((n.props.accessibilityLabel as string | undefined) ?? textOf(n)).trim();
        const role = n.props.accessibilityRole ?? n.props.role;
        if (!name || !role) bad.push(`${String(n.props.testID ?? n.type)} role=${String(role)} name="${name}"`);
      }
      n.children.forEach(visit);
    };
    visit(screen.toJSON() as unknown as Node);
    // The audit must actually see the screen's controls, or it would pass vacuously.
    if (controls === 0) bad.push('no controls found');
    return bad;
  }

  it.each([
    ['Home', () => require('../index').default],
    ['Library', () => require('../scripts/index').default],
    ['Settings', () => require('../settings/index').default],
    ['Paywall', () => require('../paywall').default],
    ['Create', () => require('../create').default],
  ])('%s: every control has a role and a name', async (_name, load) => {
    await mockRepos.scripts.create({ title: 'A script', body: 'Hello world' });
    const Screen = load();
    await renderScreen(<Screen />);
    await new Promise((r) => setTimeout(r, 50));
    expect(unnamedControls()).toEqual([]);
  });

  it.each([
    ['Editor', () => require('../scripts/[id]').default],
    ['Prepare', () => require('../prepare/[id]').default],
  ])('%s: every control has a role and a name', async (_name, load) => {
    const s = await mockRepos.scripts.create({ title: 'A script', body: 'Hello world' });
    mockParams.id = s.id;
    const Screen = load();
    await renderScreen(<Screen />);
    await new Promise((res) => setTimeout(res, 50));
    expect(unnamedControls()).toEqual([]);
  });
});
