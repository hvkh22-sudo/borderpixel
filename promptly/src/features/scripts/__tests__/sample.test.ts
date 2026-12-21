import { ar } from '../../../localization/ar';
import { de } from '../../../localization/de';
import { en, type Strings } from '../../../localization/en';
import { es } from '../../../localization/es';
import { fr } from '../../../localization/fr';
import { he } from '../../../localization/he';
import { UI_LANGUAGES } from '../../../localization/i18n';
import { pt } from '../../../localization/pt';
import { SAMPLE_SCRIPT, sampleLanguageFor, sampleLanguageOf, sampleScriptFor } from '../sample';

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

// Launch build review 2026-12-13: the first take runs in Timed mode, which never waits for a pause.
describe('sample script honesty', () => {
  const VOICE_FOLLOW_CLAIM = /waits for me|keeps up|me espera|me sigue|me acompanha|m’attend|suit mon rythme|wartet das Skript|läuft es mit|ينتظرني|يواكبني|מחכה לי|ממשיך איתי/;
  it.each([...UI_LANGUAGES])('does not promise that the script follows the speaker (%s)', (lang) => {
    expect(sampleScriptFor(lang).body).not.toMatch(VOICE_FOLLOW_CLAIM);
  });
  it('does not gender the speaker in Hebrew', () => {
    expect(sampleScriptFor('he').body).not.toMatch(/אני (קורא|עוצר|ממשיך)\b/);
  });
});

describe('sampleLanguageFor', () => {
  it('names the language of the sample sampleScriptFor returns', () => {
    for (const lang of UI_LANGUAGES) expect(sampleLanguageFor(lang)).toBe(lang);
    expect(sampleLanguageFor('it')).toBe('en');
    expect(sampleLanguageFor('xx')).toBe('en');
  });
});

describe('sampleLanguageOf', () => {
  it('recognizes each unedited sample by its text, and nothing else', () => {
    for (const lang of UI_LANGUAGES) expect(sampleLanguageOf(sampleScriptFor(lang).body)).toBe(lang);
    expect(sampleLanguageOf(`\n${SAMPLE_SCRIPT.body}  \n`)).toBe('en');
    expect(sampleLanguageOf(`${SAMPLE_SCRIPT.body} Edited.`)).toBeNull();
    expect(sampleLanguageOf('Ciao a tutti.')).toBeNull();
    expect(sampleLanguageOf('')).toBeNull();
  });
});
