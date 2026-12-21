/**
 * @jest-environment node
 */
/* Settings screen: remote-control switches, subscription label, navigation rows and the hidden unlock. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, Platform } from 'react-native';

import { diagnosticsUnlocked } from '../../features/diagnostics/tapUnlock';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { t } from '../../localization/i18n';
import { useAccess } from '../../state/access';
import { DEFAULT_PROMPTER, useSettings } from '../../state/settings';
import { renderScreen } from './testUtils';

const mockPush = jest.fn();
const mockRemoteKeys = { available: true };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.reject(new Error('no db in this test')) }));
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() } }));
jest.mock('../../services/nativeMedia', () => ({ PromptlyMedia: { remoteKeysAvailable: () => mockRemoteKeys.available } }));

beforeEach(() => {
  mockPush.mockReset();
  mockRemoteKeys.available = true;
  useSettings.getState().reset();
  useSettings.getState().hydrate({ speechLocale: 'en-US', remoteEnabled: true, remoteRecordToggle: false });
  useAccess.getState().setAccess(FREE_ACCESS);
});

async function open() {
  const Settings = require('../settings/index').default;
  await renderScreen(<Settings />);
}

describe('Settings remote control', () => {
  it('turns the remote off and hides the record option until it is back on', async () => {
    await open();
    expect(screen.getByTestId('settings-remote-record')).toBeTruthy();
    await fireEvent(screen.getByTestId('settings-remote-enabled'), 'valueChange', false);
    expect(useSettings.getState().remoteEnabled).toBe(false);
    expect(screen.queryByTestId('settings-remote-record')).toBeNull();
    await fireEvent(screen.getByTestId('settings-remote-enabled'), 'valueChange', true);
    expect(screen.getByTestId('settings-remote-record')).toBeTruthy();
  });

  it('lets the remote start and stop recording when asked', async () => {
    await open();
    await fireEvent(screen.getByTestId('settings-remote-record'), 'valueChange', true);
    expect(useSettings.getState().remoteRecordToggle).toBe(true);
    expect(screen.getByTestId('settings-remote-record').props.value).toBe(true);
  });

  it('says whether this build can use a remote at all', async () => {
    await open();
    expect(screen.getByText(t('settings.remoteSupported'))).toBeTruthy();
    await screen.unmount();
    mockRemoteKeys.available = false;
    await open();
    expect(screen.getByText(t('settings.remoteUnavailable'))).toBeTruthy();
    expect(screen.queryByText(t('settings.remoteSupported'))).toBeNull();
  });
});

describe('Settings rows', () => {
  it('shows Free, Pro or Lifetime on the subscription row', async () => {
    await open();
    expect(screen.getByText(t('subscription.free'))).toBeTruthy();
    await screen.unmount();
    useAccess.getState().setAccess({ ...FREE_ACCESS, isPro: true, source: 'subscription' });
    await open();
    expect(screen.getByText(t('subscription.pro'))).toBeTruthy();
    await screen.unmount();
    useAccess.getState().setAccess({ ...FREE_ACCESS, isPro: true, source: 'lifetime' });
    await open();
    expect(screen.getByText(t('subscription.lifetime'))).toBeTruthy();
  });

  const PAGES = [
    ['settings-subscription', '/settings/subscription'],
    ['settings-privacy', '/settings/privacy'],
    ['settings-help', '/settings/help'],
    ['settings-licenses', '/settings/licenses'],
  ] as const;

  it('opens each settings page', async () => {
    for (const [id, route] of PAGES) {
      // A fresh screen per row: after a push the screen ignores taps while the next one slides in.
      await open();
      await fireEvent.press(screen.getByTestId(id));
      await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith(route));
      await screen.unmount();
    }
  });

  it.each(PAGES)('a double tap on %s opens %s once', async (id, route) => {
    await open();
    const row = screen.getByTestId(id);
    await act(async () => {
      fireEvent.press(row);
      fireEvent.press(row);
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    // Let any second (unguarded) push land before counting.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(mockPush.mock.calls).toEqual([[route]]);
  });

  it('a quick tap on a second row while the first page opens does not stack another screen', async () => {
    await open();
    await act(async () => {
      fireEvent.press(screen.getByTestId('settings-privacy'));
      fireEvent.press(screen.getByTestId('settings-help'));
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(mockPush.mock.calls).toEqual([['/settings/privacy']]);
  });

  it('resets the teleprompter settings to the defaults once confirmed, and announces it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    try {
      useSettings.getState().setPrompter({ fontSize: 60, mirror: true });
      await open();
      await fireEvent.press(screen.getByTestId('settings-reset-prompter'));
      // Nothing changes until the confirmation is answered.
      expect(useSettings.getState().prompter).toEqual({ ...DEFAULT_PROMPTER, fontSize: 60, mirror: true });
      expect(alert).toHaveBeenCalledTimes(1);
      const [title, body, buttons] = alert.mock.calls[0]!;
      expect(title).toBe(t('settings.resetPrompter'));
      expect(body).toBe(t('settings.resetPrompterConfirm'));
      const reset = buttons!.find((b) => b.text === t('settings.resetPrompterAction'))!;
      expect(reset.style).toBe('destructive');
      await act(async () => reset.onPress!());
      expect(useSettings.getState().prompter).toEqual(DEFAULT_PROMPTER);
      // No visible status text carries a live region here, so both platforms get the announcement.
      expect(announce).toHaveBeenCalledWith(t('settings.resetPrompterDone'));
    } finally {
      alert.mockRestore();
      announce.mockRestore();
    }
  });

  it('keeps the teleprompter settings when the reset is cancelled', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    try {
      useSettings.getState().setPrompter({ fontSize: 60, mirror: true });
      await open();
      await fireEvent.press(screen.getByTestId('settings-reset-prompter'));
      const buttons = alert.mock.calls[0]![2]!;
      const cancel = buttons.find((b) => b.style === 'cancel')!;
      expect(cancel.text).toBe(t('common.cancel'));
      await act(async () => cancel.onPress?.());
      expect(useSettings.getState().prompter).toEqual({ ...DEFAULT_PROMPTER, fontSize: 60, mirror: true });
      expect(announce).not.toHaveBeenCalled();
    } finally {
      alert.mockRestore();
      announce.mockRestore();
    }
  });

  it('switches appearance and speech language', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('appearance-dark'));
    expect(useSettings.getState().appearance).toBe('dark');
    await fireEvent.press(screen.getByTestId('settings-speech-he-IL'));
    expect(useSettings.getState().speechLocale).toBe('he-IL');
  });

  describe('speech language with the iOS recognizer list (Hebrew phone, US region: device tag he-US)', () => {
    const speech = jest.requireMock<{ ExpoSpeechRecognitionModule: { getSupportedLocales: () => Promise<{ locales: string[]; installedLocales: string[] }> } }>(
      'expo-speech-recognition',
    ).ExpoSpeechRecognitionModule;
    const localization = jest.requireMock<typeof import('expo-localization')>('expo-localization');

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageTag: 'he-US' } as ReturnType<typeof localization.getLocales>[number]]);
    });
    afterEach(() => jest.restoreAllMocks());

    it('offers no "Hebrew (US)" row and stores he-IL when Hebrew is picked', async () => {
      jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales: ['en-US', 'en-GB', 'he-IL'], installedLocales: [] });
      await open();
      await waitFor(() => expect(screen.queryByTestId('settings-speech-he-US')).toBeNull());
      expect(screen.queryByText(`${t('settings.speechLanguageNames.he')} (US)`)).toBeNull();
      expect(screen.getAllByText(t('settings.speechLocaleNames.he-IL'))).toHaveLength(1);
      await fireEvent.press(screen.getByTestId('settings-speech-he-IL'));
      expect(useSettings.getState().speechLocale).toBe('he-IL');
    });

    it('stores the supported locale when the stored value is still the unsupported device tag', async () => {
      jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales: ['en-US', 'he-IL'], installedLocales: [] });
      useSettings.getState().hydrate({ speechLocale: 'he-US' });
      await open();
      await waitFor(() => expect(screen.queryByTestId('settings-speech-he-US')).toBeNull());
      expect(screen.getByTestId('settings-speech-he-IL').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
      await fireEvent.press(screen.getByTestId('settings-speech-he-IL'));
      expect(useSettings.getState().speechLocale).toBe('he-IL');
    });

    it('maps a stored unsupported tag once the list arrives, without a tap (a pick made while it loaded)', async () => {
      jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales: ['en-US', 'he-IL'], installedLocales: [] });
      useSettings.getState().hydrate({ speechLocale: 'he-US' });
      await open();
      await waitFor(() => expect(useSettings.getState().speechLocale).toBe('he-IL'));
    });

    it('lists the device tag as before when the list is unknown (Android, failed query)', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      await open();
      await fireEvent.press(screen.getByTestId('settings-speech-he-US'));
      expect(useSettings.getState().speechLocale).toBe('he-US');
    });
  });

  it('names a speech region without its own entry by language and region, and an unknown language by its code', async () => {
    useSettings.getState().hydrate({ speechLocale: 'fr-CA' });
    await open();
    expect(screen.getByText(`${t('settings.speechLanguageNames.fr')} (CA)`)).toBeTruthy();
    await screen.unmount();
    useSettings.getState().hydrate({ speechLocale: 'es-419' });
    await open();
    // A numeric region would be read out as a number: the language name alone.
    expect(screen.getByText(t('settings.speechLanguageNames.es'))).toBeTruthy();
    await screen.unmount();
    useSettings.getState().hydrate({ speechLocale: 'xx-YY' });
    await open();
    expect(screen.getByText('xx-YY')).toBeTruthy();
  });
});

describe('Settings hidden diagnostics unlock', () => {
  it('needs five quick taps: slow taps start over, and the unlock lasts for the session', async () => {
    const now = jest.spyOn(Date, 'now');
    try {
      await open();
      const version = screen.getByTestId('settings-version');
      let clock = 1_000_000;
      // Four quick taps, a pause, then four more: never five in a row.
      for (let i = 0; i < 4; i++) {
        now.mockReturnValue((clock += 300));
        await fireEvent.press(version);
      }
      clock += 5_000;
      for (let i = 0; i < 4; i++) {
        now.mockReturnValue((clock += 300));
        await fireEvent.press(version);
      }
      expect(mockPush).not.toHaveBeenCalled();
      expect(diagnosticsUnlocked(false)).toBe(false);
      now.mockReturnValue((clock += 300));
      await fireEvent.press(version);
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/settings/diagnostics'));
      // Release builds then accept the diagnostics deep link for the rest of the session.
      expect(diagnosticsUnlocked(false)).toBe(true);
    } finally {
      now.mockRestore();
    }
  });
});
