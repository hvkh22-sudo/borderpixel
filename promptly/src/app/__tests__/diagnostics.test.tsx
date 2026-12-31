/**
 * @jest-environment node
 */
/* Diagnostics screen: facts, overrides persisted to KV, copyable report, hidden entry in Settings. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { diagnosticsLog, DIAGNOSTICS_LOG_KEY } from '../../services/diagnosticsLog';
import { DEFAULT_OVERRIDES, OVERRIDES_KEY, useDiagnosticsOverrides } from '../../services/diagnosticsOverrides';
import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();
const mockCopy = jest.fn<Promise<boolean>, [string]>(async () => true);

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (s: string) => mockCopy(s), getStringAsync: async () => '' }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '42' }));
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: () => true,
    supportsRecording: () => true,
    supportsOnDeviceRecognition: () => true,
    getSupportedLocales: async () => ({ locales: ['he-IL', 'en-US'], installedLocales: ['en-US'] }),
    addListener: () => ({ remove() {} }),
  },
}));
jest.mock('../../services/nativeMedia', () => ({
  PromptlyMedia: { isAvailable: () => true, remoteKeysAvailable: () => false },
}));
const mockSelfTest = jest.fn();
jest.mock('../../services/mediaSelfTest', () => ({ runMediaSelfTest: (...a: unknown[]) => mockSelfTest(...a) }));
// Store builds ship AI off (AI_ENABLED false, no AI base URL); internal AI test builds turn it on.
let mockAiAvailable = false;
jest.mock('../../services/ai', () => ({ ...jest.requireActual('../../services/ai'), aiAvailable: () => mockAiAvailable }));
const prevOverridesFlag = process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES;
afterEach(() => {
  if (prevOverridesFlag === undefined) delete process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES;
  else process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES = prevOverridesFlag;
});
beforeEach(async () => {
  // Internal builds (development, preview) set this; the store builds do not.
  process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES = 'on';
  mockAiAvailable = false;
  mockSelfTest.mockReset();
  mockRepos = await createRepos();
  mockPush.mockReset();
  mockCopy.mockClear();
  useDiagnosticsOverrides.setState(DEFAULT_OVERRIDES);
  useSettings.getState().hydrate({ speechLocale: 'he-IL' });
  await diagnosticsLog.clear();
});

async function open() {
  const Diagnostics = require('../settings/diagnostics').default;
  await renderScreen(<Diagnostics />);
  await screen.findByTestId('diagnostics-facts');
}

describe('Diagnostics screen', () => {
  it('shows device facts, decisions and recent errors', async () => {
    diagnosticsLog.record('mux', 'mux_failed_ios', new Error('Export failed for file:///var/x.wav'));
    await open();
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('Recorded by the camera')).toBeTruthy();
    expect(screen.getByText(/2 supported: en-US, he-IL/)).toBeTruthy();
    expect(screen.getByText(/mux · mux_failed_ios — Export failed for <path>/)).toBeTruthy();
  });

  it('switching the iOS strategy persists it and changes the audio decision', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('diagnostics-vf-separate'));
    expect(await screen.findByText('Recorded separately, merged after the take')).toBeTruthy();
    await waitFor(async () => expect(await mockRepos.kv.get(OVERRIDES_KEY, null)).toMatchObject({ iosVoiceFollowAudio: 'separate' }));

    await fireEvent.press(screen.getByTestId('diagnostics-vf-default'));
    expect(await screen.findByText('Recorded by the camera')).toBeTruthy();
    await waitFor(async () => expect(await mockRepos.kv.get(OVERRIDES_KEY, null)).toMatchObject({ iosVoiceFollowAudio: null }));
  });

  it('burn-in and integrity toggles persist', async () => {
    mockAiAvailable = true;
    await open();
    await fireEvent.press(screen.getByTestId('diagnostics-burnin-on'));
    await fireEvent(screen.getByTestId('diagnostics-integrity'), 'valueChange', false);
    await waitFor(async () =>
      expect(await mockRepos.kv.get(OVERRIDES_KEY, null)).toEqual({ iosVoiceFollowAudio: null, burnIn: 'on', integrityHeaders: false }),
    );
    expect(useDiagnosticsOverrides.getState().burnIn).toBe('on');
  });

  it('hides the burn-in override in a build without EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES=on', async () => {
    delete process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES;
    mockAiAvailable = true;
    await open();
    expect(screen.queryByTestId('diagnostics-burnin-default')).toBeNull();
    expect(screen.queryByTestId('diagnostics-burnin-on')).toBeNull();
    expect(screen.queryByText('Overrides the build flag on this device only.')).toBeNull();
    // The other test controls stay.
    expect(screen.getByTestId('diagnostics-integrity')).toBeTruthy();
    expect(screen.getByTestId('diagnostics-reset')).toBeTruthy();
  });

  it('hides the integrity headers toggle when AI is unavailable (it only affects AI requests)', async () => {
    await open();
    expect(screen.queryByTestId('diagnostics-integrity')).toBeNull();
    expect(screen.queryByText('Send integrity headers')).toBeNull();
    // The overrides that do something in this build stay.
    expect(screen.getByTestId('diagnostics-burnin-default')).toBeTruthy();
    expect(screen.getByTestId('diagnostics-reset')).toBeTruthy();
  });

  it('copies a plain-text report without user content', async () => {
    await mockRepos.scripts.create({ title: 'Secret title', body: 'My private script' });
    diagnosticsLog.record('speech', 'audio-capture');
    await open();
    await fireEvent.press(screen.getByTestId('diagnostics-copy'));
    expect(mockCopy).toHaveBeenCalledTimes(1);
    const report = mockCopy.mock.calls[0]![0];
    expect(report).toContain('Camfident diagnostics report');
    expect(report).toContain('build: 42');
    expect(report).toContain('speech audio-capture');
    expect(report).not.toContain('private');
    expect(report).not.toContain('Secret');
    expect(screen.getByTestId('diagnostics-notice')).toBeTruthy();
  });

  it('announces a second copy too (the notice is cleared before each copy)', async () => {
    const { AccessibilityInfo, Platform } = require('react-native');
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The preset's mock keeps an earlier test's announcements: only this test's count.
    spy.mockClear();
    const copied = () => spy.mock.calls.filter(([m]) => m === 'Report copied. Paste it into your message.');
    const os = Platform.OS;
    Platform.OS = 'ios';
    try {
      await open();
      await fireEvent.press(screen.getByTestId('diagnostics-copy'));
      await waitFor(() => expect(screen.getByTestId('diagnostics-notice')).toBeTruthy());
      await waitFor(() => expect(copied()).toHaveLength(1));
      await fireEvent.press(screen.getByTestId('diagnostics-copy'));
      await waitFor(() => expect(copied()).toHaveLength(2));
    } finally {
      Platform.OS = os;
      spy.mockRestore();
    }
  });

  it('runs the media self-test and shows each check', async () => {
    mockSelfTest.mockImplementation(async (onStep: (s: string) => void) => {
      onStep('burnIn');
      return {
        checks: [
          { id: 'input', ok: true, detail: '360×640, 2000 ms, audio yes' },
          { id: 'burnInAudio', ok: false, detail: 'no audio track' },
        ],
        text: 'media self-test (android): FAIL 1\nPASS input: 360×640\nFAIL burnInAudio: no audio track',
      };
    });
    await open();
    await fireEvent.press(screen.getByTestId('selftest-run'));
    expect(await screen.findByTestId('selftest-fail')).toBeTruthy();
    expect(screen.getByText('Failed: 1 of 2 checks')).toBeTruthy();
    expect(screen.getByText('✗ Burn-in keeps the sound: \u2066no audio track\u2069')).toBeTruthy();
    expect(screen.getByText('Media self-test found a problem. Copy the report and send it.')).toBeTruthy();
    // The copied report carries the self-test result.
    await fireEvent.press(screen.getByTestId('diagnostics-copy'));
    expect(mockCopy.mock.calls[0]![0]).toContain('FAIL burnInAudio: no audio track');
  });

  it('shows a pass line when every check passes', async () => {
    mockSelfTest.mockResolvedValue({ checks: [{ id: 'input', ok: true, detail: 'ok' }], text: 'media self-test (ios): PASS' });
    await open();
    await fireEvent.press(screen.getByTestId('selftest-run'));
    expect(await screen.findByTestId('selftest-pass')).toBeTruthy();
    expect(screen.getByText('Passed: all 1 checks')).toBeTruthy();
  });

  it('shows report-only checks under their own label, outside the pass count (B118)', async () => {
    mockSelfTest.mockResolvedValue({
      checks: [
        { id: 'input', ok: true, detail: 'ok' },
        { id: 'burnInRtl', ok: false, reportOnly: true, detail: 'boom' },
      ],
      text: 'media self-test (android): PASS',
    });
    await open();
    await fireEvent.press(screen.getByTestId('selftest-run'));
    expect(await screen.findByTestId('selftest-pass')).toBeTruthy();
    expect(screen.getByText('Passed: all 1 checks')).toBeTruthy();
    expect(screen.getByTestId('selftest-report-only')).toBeTruthy();
    expect(screen.getByText('Report only (not counted in the result)')).toBeTruthy();
    expect(screen.getByText('✗ Burn-in: right-to-left caption: \u2066boom\u2069')).toBeTruthy();
  });

  it('clears the error list', async () => {
    diagnosticsLog.record('export', 'srt');
    await open();
    await fireEvent.press(screen.getByTestId('diagnostics-clear-errors'));
    expect(await screen.findByText('No errors recorded.')).toBeTruthy();
    expect(await mockRepos.kv.get(DIAGNOSTICS_LOG_KEY, null)).toEqual([]);
  });
});

describe('Diagnostics speech-language lines in other UI languages', () => {
  const { setLanguage } = require('../../localization/i18n');
  afterEach(() => setLanguage('en'));

  const locales = () => screen.getByTestId('diagnostics-locales');
  const textOf = (node: ReturnType<typeof screen.getByTestId>): string =>
    ([] as unknown[]).concat(node.props.children).join('');

  it('shows one colon in Arabic, where the count already reads "label: n"', async () => {
    setLanguage('ar');
    await open();
    const line = textOf(locales());
    expect(line).toContain('he-IL');
    expect(line.split(':')).toHaveLength(2);
    const installed = screen.getByText(/en-US$/);
    expect(textOf(installed).split(':')).toHaveLength(2);
    expect(textOf(installed)).toContain('واحدة');
  }, 15000);

  it('uses the singular and a space before the colon in French for one installed language', async () => {
    setLanguage('fr');
    await open();
    expect(textOf(locales())).toBe('2 langues prises en charge\u00a0: en-US, he-IL');
    expect(screen.getByText('1 langue installée pour l’usage hors ligne\u00a0: en-US')).toBeTruthy();
  }, 15000);
});

describe('Diagnostics self-test lines in a right-to-left UI', () => {
  const { setLanguage } = require('../../localization/i18n');
  afterEach(() => setLanguage('en'));
  const textOf = (node: ReturnType<typeof screen.getByTestId>): string =>
    ([] as unknown[]).concat(node.props.children).join('');

  it('keeps the English size, arrow and ms detail in an LTR isolate after the Hebrew label', async () => {
    mockSelfTest.mockResolvedValue({
      checks: [
        { id: 'input', ok: true, detail: '1080×1920, 2000 ms, audio yes' },
        { id: 'burnInSize', ok: true, detail: '1080×1920 → 1080×1920' },
      ],
      text: 'media self-test (android): PASS',
    });
    setLanguage('he');
    await open();
    await fireEvent.press(screen.getByTestId('selftest-run'));
    expect(await screen.findByTestId('selftest-pass')).toBeTruthy();
    // LRI ... PDI around the detail only; without it the bidi algorithm shows '1920×1080' and a reversed arrow.
    expect(textOf(screen.getByTestId('selftest-input'))).toBe('✓ קליפ הבדיקה: \u20661080×1920, 2000 ms, audio yes\u2069');
    expect(textOf(screen.getByTestId('selftest-burnInSize'))).toBe('✓ הצריבה שומרת על הגודל: \u20661080×1920 → 1080×1920\u2069');
  }, 15000);
});

describe('Settings hidden entry', () => {
  it('opens diagnostics after 5 taps on the version', async () => {
    const Settings = require('../settings/index').default;
    await renderScreen(<Settings />);
    const version = screen.getByTestId('settings-version');
    for (let i = 0; i < 4; i++) await fireEvent.press(version);
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(version);
    expect(mockPush).toHaveBeenCalledWith('/settings/diagnostics');
  });
});

describe('Diagnostics on Android', () => {
  it('hides the iOS-only audio strategy control', async () => {
    const { Platform } = require('react-native');
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      const Diagnostics = require('../settings/diagnostics').default;
      await renderScreen(<Diagnostics />);
      expect(await screen.findByTestId('diagnostics-burnin-default')).toBeTruthy();
      expect(screen.queryByTestId('diagnostics-vf-separate')).toBeNull();
    } finally {
      Platform.OS = os;
    }
  });
});
