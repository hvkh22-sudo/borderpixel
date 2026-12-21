import { Platform } from 'react-native';

import { useSettings } from '../settings';
import { alignSpeechLocale } from '../speechLocaleSync';

const speech = (require('expo-speech-recognition') as {
  ExpoSpeechRecognitionModule: { getSupportedLocales: () => Promise<{ locales: string[]; installedLocales: string[] }> };
}).ExpoSpeechRecognitionModule;

describe('alignSpeechLocale (round 10: iOS rejects "he-US")', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'ios'));
  afterEach(() => {
    jest.restoreAllMocks();
    useSettings.getState().set({ speechLocale: 'en-US' });
  });

  it('switches an unsupported tag to the same language\'s supported locale', async () => {
    jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales: ['en-US', 'he-IL'], installedLocales: [] });
    useSettings.getState().set({ speechLocale: 'he-US' });
    await alignSpeechLocale();
    expect(useSettings.getState().speechLocale).toBe('he-IL');
  });

  it('runs after Delete all resets the settings to the device tag', async () => {
    jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales: ['en-US', 'he-IL'], installedLocales: [] });
    const localization = require('expo-localization') as { getLocales: () => unknown };
    jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageCode: 'he', languageTag: 'he-US' }]);
    useSettings.getState().reset();
    expect(useSettings.getState().speechLocale).toBe('he-US');
    await alignSpeechLocale();
    expect(useSettings.getState().speechLocale).toBe('he-IL');
  });

  it('drops the answer when the caller is gone or the user picked another locale meanwhile', async () => {
    let answer: (v: { locales: string[]; installedLocales: string[] }) => void = () => {};
    jest.spyOn(speech, 'getSupportedLocales').mockReturnValue(new Promise((res) => (answer = res)));
    useSettings.getState().set({ speechLocale: 'he-US' });
    const p = alignSpeechLocale();
    useSettings.getState().set({ speechLocale: 'en-GB' });
    answer({ locales: ['en-US', 'he-IL'], installedLocales: [] });
    await p;
    expect(useSettings.getState().speechLocale).toBe('en-GB');

    jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales: ['en-US', 'he-IL'], installedLocales: [] });
    useSettings.getState().set({ speechLocale: 'he-US' });
    await alignSpeechLocale(() => false);
    expect(useSettings.getState().speechLocale).toBe('he-US');
  });
});
