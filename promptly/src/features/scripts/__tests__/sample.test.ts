import { ar } from '../../../localization/ar';
import { de } from '../../../localization/de';
import { en, type Strings } from '../../../localization/en';
import { es } from '../../../localization/es';
import { fr } from '../../../localization/fr';
import { he } from '../../../localization/he';
import { UI_LANGUAGES } from '../../../localization/i18n';
import { pt } from '../../../localization/pt';
import { SAMPLE_SCRIPT, sampleScriptFor } from '../sample';

const DICTIONARIES: Record<string, Strings> = { en, he, es, pt, fr, de, ar };

describe('sampleScriptFor', () => {
  it('returns the Hebrew sample for a Hebrew UI', () => {
    const heSample = sampleScriptFor('he');
    expect(heSample.body).toMatch(/טלפרומפטר/);
    expect(heSample.title).not.toBe(SAMPLE_SCRIPT.title);
  });

  it('has its own sample for every UI language', () => {
    expect([...UI_LANGUAGES].sort()).toEqual(['ar', 'de', 'en', 'es', 'fr', 'he', 'pt']);
    for (const lang of UI_LANGUAGES) {
      const sample = sampleScriptFor(lang);
      expect(sample.title.trim()).not.toBe('');
      expect(sample.body.trim()).not.toBe('');
      expect(sample.body.split(/\n\s*\n/)).toHaveLength(SAMPLE_SCRIPT.body.split(/\n\s*\n/).length);
      if (lang !== 'en') expect(sample).not.toBe(SAMPLE_SCRIPT);
    }
  });

  it('names the Record button exactly as the editor labels it', () => {
    for (const lang of UI_LANGUAGES) {
      expect(sampleScriptFor(lang).body).toContain(DICTIONARIES[lang]!.editor.record);
    }
  });

  it('falls back to English for languages without a sample', () => {
    expect(sampleScriptFor('en')).toBe(SAMPLE_SCRIPT);
    expect(sampleScriptFor('xx')).toBe(SAMPLE_SCRIPT);
  });
});
