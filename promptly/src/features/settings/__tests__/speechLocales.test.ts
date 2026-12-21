import { canonicalSpeechLocale, speechLocaleOptions } from '../speechLocales';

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

  it('lists the UI language\'s speech locale after the current one', () => {
    expect(speechLocaleOptions('en-US', 'fr').slice(0, 2)).toEqual(['en-US', 'fr-FR']);
    expect(speechLocaleOptions('en-US', 'ar').slice(0, 2)).toEqual(['en-US', 'ar-SA']);
    expect(speechLocaleOptions('en-US', 'en').slice(0, 2)).toEqual(['en-US', 'en-GB']);
  });
});
