/* Settings › Help: FAQ (B41), a prefilled support e-mail with a fallback when no mail app is set up
 * (B34), and a copyable technical report that needs no hidden menu (B36). */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Linking, Platform } from 'react-native';

import { renderScreen } from './testUtils';

const mockCollect = jest.fn();
jest.mock('../../services/diagnostics', () => ({ collectDiagnostics: (l: string) => mockCollect(l) }));
jest.mock('../../services/config', () => ({ config: { supportEmail: 'help@example.com' } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } }));

const Help = require('../settings/help').default;

const DATA = {
  generatedAt: Date.UTC(2026, 11, 13),
  app: { name: 'Camfident', version: '1.0.0', build: '42', runtime: 'standalone, sdk 58, release' },
  os: { name: 'ios', version: '18.2' },
  device: { os: 'ios', recognitionAvailable: true, recognizerCanPersistAudio: true, mediaModuleAvailable: true, onDeviceRecognition: true, remoteKeys: true },
  support: { voiceFollow: { ok: true }, captions: { ok: true }, burnIn: { ok: false, reason: 'flag_off' } },
  voiceFollowAudio: { strategy: 'shared', source: 'build', plan: { separateAudio: false, reason: 'ios_shared' } },
  speechLocales: { current: 'en-US', supported: ['en-US'], installed: [] },
  flags: { build: { voiceFollow: true }, effective: { voiceFollow: true } },
  overrides: { iosVoiceFollowAudio: 'default', burnIn: 'default', integrityHeaders: false },
  services: { purchasesConfigured: true, aiBaseUrlSet: false, playCloudProjectSet: false },
  errors: [{ at: Date.UTC(2026, 11, 12), source: 'export', code: 'video_share', message: 'Export failed for <path>' }],
};

let openURL: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  mockCollect.mockResolvedValue(DATA);
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

describe('Help FAQ', () => {
  it('answers SRT use, the free Voice Follow takes, Restore, a new phone and Bluetooth mics', async () => {
    await renderScreen(<Help />);
    for (const q of [
      'What can I do with the SRT captions file?',
      'How many free Voice Follow takes do I get?',
      'I reinstalled Camfident. How do I get Pro back?',
      'How do I move my scripts to a new phone?',
      'Can I use an external or Bluetooth mic?',
    ]) {
      expect(screen.getByRole('header', { name: q })).toBeTruthy();
    }
    expect(screen.getByText(/YouTube, LinkedIn, X and Vimeo/)).toBeTruthy();
    expect(screen.getByText(/You get 10 free takes with Voice Follow/)).toBeTruthy();
  });
});

describe('Bluetooth mic answer', () => {
  it('says Voice Follow does not use a Bluetooth mic on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await renderScreen(<Help />);
    expect(screen.getByText(/With Voice Follow on, Camfident doesn’t use Bluetooth mics/)).toBeTruthy();
    expect(screen.queryByText(/lag or missed words/)).toBeNull();
  });

  it('keeps the lag advice on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderScreen(<Help />);
    expect(screen.getByText(/lag or missed words/)).toBeTruthy();
  });
});

describe('Contact support', () => {
  it('opens a prefilled e-mail with the app version, OS and device, and nothing else', async () => {
    await renderScreen(<Help />);
    await fireEvent.press(screen.getByTestId('help-contact'));
    expect(openURL).toHaveBeenCalledTimes(1);
    const url = String(openURL.mock.calls[0]![0]);
    // Encoded here, so a renamed app with a space in its name still matches.
    expect(url.startsWith(`mailto:help@example.com?subject=${encodeURIComponent('Camfident support')}&body=`)).toBe(true);
    const body = decodeURIComponent(url.split('&body=')[1]!);
    const details = body.split('\n').filter((l) => l.includes(':'));
    expect(details.map((l) => l.split(':')[0])).toEqual(['Technical details (you can delete them)', 'App version', 'Operating system', 'Device']);
    expect(screen.queryByTestId('help-contact-fallback')).toBeNull();
  });

  it('shows the address with a Copy button when no mail app can open it', async () => {
    openURL.mockRejectedValue(new Error('No Activity found to handle Intent'));
    await renderScreen(<Help />);
    await fireEvent.press(screen.getByTestId('help-contact'));
    expect(await screen.findByTestId('help-contact-fallback')).toBeTruthy();
    expect(screen.getByText('help@example.com')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('help-copy-address'));
    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith('help@example.com'));
    expect(await screen.findByText('Address copied.')).toBeTruthy();
  });
});

describe('Copy technical report', () => {
  it('copies the same sanitized report as Diagnostics, from Help', async () => {
    await renderScreen(<Help />);
    await fireEvent.press(screen.getByTestId('help-copy-report'));
    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledTimes(1));
    const report = (Clipboard.setStringAsync as jest.Mock).mock.calls[0]![0] as string;
    expect(report).toMatch(/^Camfident diagnostics report/);
    expect(report).toContain('version: 1.0.0');
    expect(report).toContain('export video_share — Export failed for <path>');
    expect(await screen.findByText('Technical report copied. Paste it into your e-mail to support.')).toBeTruthy();
  });

  it('says so when the report cannot be copied', async () => {
    mockCollect.mockRejectedValue(new Error('boom'));
    await renderScreen(<Help />);
    await fireEvent.press(screen.getByTestId('help-copy-report'));
    expect(await screen.findByText('Couldn’t copy the report.')).toBeTruthy();
  });

  it('has no override controls', async () => {
    await renderScreen(<Help />);
    expect(screen.queryByTestId('diagnostics-reset')).toBeNull();
    expect(screen.queryByTestId('diagnostics-integrity')).toBeNull();
  });
});
