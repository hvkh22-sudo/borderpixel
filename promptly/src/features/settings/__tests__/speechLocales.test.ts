import { canonicalSpeechLocale, speechLocaleOptions, supportedSpeechLocale } from '../speechLocales';

describe('speechLocaleOptions', () => {
  it('lists the current locale first so it shows as selected', () => {
    expect(speechLocaleOptions('he-IL', 'he')[0]).toBe('he-IL');
    expect(speechLocaleOptions('fr-FR', 'en')[0]).toBe('fr-FR');
  });

  it('offers Hebrew to everyone and puts it first for a Hebrew UI', () => {
    expect(speechLocaleOptions('en-US', 'en')).toContain('he-IL');
    expect(speechLocaleOptions('en-US', 'he').slice(0, 2)).toEqual(['en-US', 'he-IL']);
  });

  it('does not repeat locales and maps legacy "iw" to Hebrew', () => {
    const opts = speechLocaleOptions('iw_IL', 'he');
    expect(opts[0]).toBe('he-IL');
    expect(new Set(opts).size).toBe(opts.length);
    expect(canonicalSpeechLocale('en-us')).toBe('en-US');
  });

  it('adds the default region to a bare language (iOS reports "he")', () => {
    expect(canonicalSpeechLocale('he')).toBe('he-IL');
    expect(canonicalSpeechLocale('en')).toBe('en-US');
    expect(canonicalSpeechLocale('fr')).toBe('fr-FR');
    expect(canonicalSpeechLocale('pt')).toBe('pt-BR');
    expect(canonicalSpeechLocale('xx')).toBe('xx');
    expect(speechLocaleOptions('he', 'he').filter((l) => l.startsWith('he'))).toEqual(['he-IL']);
  });

  it('drops a script subtag so iOS gets a supported locale (zh-Hans-CN -> zh-CN)', () => {
    expect(canonicalSpeechLocale('zh-Hans-CN')).toBe('zh-CN');
    expect(canonicalSpeechLocale('zh-Hant-TW')).toBe('zh-TW');
    expect(canonicalSpeechLocale('zh_Hant_HK')).toBe('zh-HK');
    expect(canonicalSpeechLocale('zh-Hant-HK')).toBe('zh-HK');
    expect(canonicalSpeechLocale('zh-Hans')).toBe('zh-CN');
    expect(canonicalSpeechLocale('zh-Hant')).toBe('zh-TW');
    expect(canonicalSpeechLocale('sr-Latn-RS')).toBe('sr-RS');
    expect(canonicalSpeechLocale('zh-Hans-CN-u-ca-chinese')).toBe('zh-CN');
    expect(canonicalSpeechLocale('zh-Hant-u-ca-chinese')).toBe('zh-TW');
    expect(canonicalSpeechLocale('es-419')).toBe('es-419');
    expect(canonicalSpeechLocale('he-IL')).toBe('he-IL');
  });

  it('repairs values stored upper-cased by older builds (zh-HANS-CN)', () => {
    expect(canonicalSpeechLocale('zh-HANS-CN')).toBe('zh-CN');
    expect(canonicalSpeechLocale('zh-HANT-TW')).toBe('zh-TW');
    expect(canonicalSpeechLocale('sr-LATN-RS')).toBe('sr-RS');
    expect(speechLocaleOptions('zh-HANS-CN', 'en')[0]).toBe('zh-CN');
  });

  // Android 14+ with Regional preferences reports tags such as "en-US-u-fw-mon" (first day of week).
  it('drops Unicode extensions and private-use subtags without a script (en-US-u-fw-mon -> en-US)', () => {
    expect(canonicalSpeechLocale('en-US-u-fw-mon')).toBe('en-US');
    expect(canonicalSpeechLocale('he-IL-u-mu-celsius')).toBe('he-IL');
    expect(canonicalSpeechLocale('ar-EG-u-nu-latn')).toBe('ar-EG');
    expect(canonicalSpeechLocale('es-419-u-ca-gregory')).toBe('es-419');
    expect(canonicalSpeechLocale('en-US-x-private')).toBe('en-US');
    expect(canonicalSpeechLocale('en-u-fw-mon')).toBe('en-US');
    expect(canonicalSpeechLocale('iw_IL_u_nu_latn')).toBe('he-IL');
    // Variants are dropped as after a script: the recognizers take language-REGION only.
    expect(canonicalSpeechLocale('ca-ES-valencia')).toBe('ca-ES');
  });

  it('repairs extension tags stored upper-cased by earlier builds (EN-US-U-FW-MON)', () => {
    expect(canonicalSpeechLocale('EN-US-U-FW-MON')).toBe('en-US');
    expect(canonicalSpeechLocale('HE-IL-U-MU-CELSIUS')).toBe('he-IL');
    expect(speechLocaleOptions('EN-US-U-FW-MON', 'en', 'en-US-u-fw-mon')).toEqual(speechLocaleOptions('en-US', 'en', 'en-US'));
  });

  it('lists the UI language\'s speech locale after the current one', () => {
    expect(speechLocaleOptions('en-US', 'fr').slice(0, 2)).toEqual(['en-US', 'fr-FR']);
    expect(speechLocaleOptions('en-US', 'ar').slice(0, 2)).toEqual(['en-US', 'ar-SA']);
    expect(speechLocaleOptions('en-US', 'en').slice(0, 2)).toEqual(['en-US', 'en-GB']);
  });

  // The device's regional locale (es-MX, ru-RU, ...) is the default speech locale; it has to stay
  // in the list after the user picks another entry, or it can never be chosen again.
  describe('device locale', () => {
    const localization = jest.requireMock<typeof import('expo-localization')>('expo-localization');
    const mockDevice = (languageTag: string) =>
      jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageTag } as ReturnType<typeof localization.getLocales>[number]]);

    afterEach(() => jest.restoreAllMocks());

    it('keeps the device locale listed after another entry is picked', () => {
      mockDevice('es-MX');
      expect(speechLocaleOptions('es-ES', 'es')).toContain('es-MX');
      expect(speechLocaleOptions('es-ES', 'es').slice(0, 2)).toEqual(['es-ES', 'es-MX']);
    });

    it('lists the device locale right after the current one with an English UI', () => {
      mockDevice('ru_RU');
      expect(speechLocaleOptions('en-US', 'en').slice(0, 3)).toEqual(['en-US', 'ru-RU', 'en-GB']);
    });

    it('does not repeat the device locale when it is the current choice', () => {
      mockDevice('es-MX');
      const opts = speechLocaleOptions('es-MX', 'es');
      expect(opts.filter((l) => l === 'es-MX')).toHaveLength(1);
      expect(new Set(opts).size).toBe(opts.length);
    });

    it('accepts the device tag as a parameter', () => {
      expect(speechLocaleOptions('en-US', 'en', 'fr_CA').slice(0, 2)).toEqual(['en-US', 'fr-CA']);
      expect(speechLocaleOptions('ar-SA', 'ar', 'ar-EG').slice(0, 2)).toEqual(['ar-SA', 'ar-EG']);
    });
  });

  // iOS reports "he-US" for a Hebrew phone set to the US region; SFSpeechRecognizer only takes he-IL.
  describe('with the recognizer locale list (iOS)', () => {
    const IOS = ['en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IN', 'he-IL', 'fr-FR', 'fr-CA', 'es-ES', 'es-MX', 'ar-SA'];

    it('maps the device locale to a supported one and lists it once', () => {
      const opts = speechLocaleOptions('he-IL', 'he', 'he-US', IOS);
      expect(opts.filter((l) => l === 'he-IL')).toHaveLength(1);
      expect(opts).not.toContain('he-US');
      expect(new Set(opts).size).toBe(opts.length);
    });

    it('maps an unsupported current choice too, so no unsupported row is offered', () => {
      const opts = speechLocaleOptions('he-US', 'en', 'he-US', IOS);
      expect(opts[0]).toBe('he-IL');
      expect(opts).not.toContain('he-US');
    });

    it('drops entries of languages the recognizer does not support, but keeps the current choice', () => {
      expect(speechLocaleOptions('en-US', 'de', 'ru-RU', IOS)).toEqual(['en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IN', 'he-IL']);
      expect(speechLocaleOptions('xx-YY', 'en', 'en-US', IOS)[0]).toBe('xx-YY');
    });

    it('keeps every option a supported locale or the current choice', () => {
      const opts = speechLocaleOptions('en-US', 'fr', 'en-IL', IOS);
      expect(opts.every((l) => IOS.includes(l))).toBe(true);
      expect(opts.slice(0, 2)).toEqual(['en-US', 'fr-FR']);
    });

    it('lists exactly as before when the list is empty (Android, unknown)', () => {
      expect(speechLocaleOptions('en-US', 'en', 'he-US', [])).toEqual(speechLocaleOptions('en-US', 'en', 'he-US'));
      expect(speechLocaleOptions('en-US', 'en', 'he-US', []).slice(0, 2)).toEqual(['en-US', 'he-US']);
    });
  });
});

// iOS appends the device region to a language without regional variants ("he-US", "en-IL"), and
// SFSpeechRecognizer only takes its exact supported locales ("language-not-supported" otherwise).
describe('supportedSpeechLocale', () => {
  it('maps a device-region tag to the language\'s default region when supported (he-US -> he-IL)', () => {
    expect(supportedSpeechLocale('he-US', ['he-IL', 'en-US'])).toBe('he-IL');
    expect(supportedSpeechLocale('en-IL', ['en-GB', 'en-US', 'he-IL'])).toBe('en-US');
  });

  it('falls back to the first supported locale of the same language', () => {
    expect(supportedSpeechLocale('en-IL', ['en-GB', 'en-IN', 'he-IL'])).toBe('en-GB');
    expect(supportedSpeechLocale('he-US', ['iw-IL'])).toBe('he-IL');
  });

  it('keeps a supported tag, in the canonical dash form of the supported list', () => {
    expect(supportedSpeechLocale('en-IN', ['en-US', 'en-IN'])).toBe('en-IN');
    expect(supportedSpeechLocale('en-in', ['en_IN', 'en-US'])).toBe('en-IN');
    expect(supportedSpeechLocale('zh-TW', ['zh-TW', 'zh-CN'])).toBe('zh-TW');
  });

  it('never switches to another language: an unknown language is kept', () => {
    expect(supportedSpeechLocale('fr-FR', ['he-IL', 'en-US'])).toBe('fr-FR');
    expect(supportedSpeechLocale('xx', ['en-US'])).toBe('xx');
  });

  it('keeps the tag when the supported list is empty or unknown (Android, older OS)', () => {
    expect(supportedSpeechLocale('he-US', [])).toBe('he-US');
    expect(supportedSpeechLocale('he-US', undefined as unknown as string[])).toBe('he-US');
  });
});
