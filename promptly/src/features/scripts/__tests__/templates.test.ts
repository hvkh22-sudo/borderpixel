import { countWords, estimateSpeakingSeconds } from '../../voice-follow/text';
import { UI_LANGUAGES } from '../../../localization/i18n';
import { templateById, templatesFor, unfilledBlanks } from '../templates';

const LANGUAGES = ['en', 'he', 'es', 'pt', 'fr', 'de', 'ar'];
const paragraphs = (body: string) => body.split(/\n\s*\n/).length;

describe('script templates', () => {
  it('has the same templates, in the same order, in every language', () => {
    const ids = templatesFor('en').map((t) => t.id);
    expect(ids).toHaveLength(8);
    expect(templatesFor('xx')).toBe(templatesFor('en'));
    for (const lang of LANGUAGES) {
      expect(templatesFor(lang).map((t) => t.id)).toEqual(ids);
      for (const tpl of templatesFor(lang)) {
        expect(tpl.title.trim()).not.toBe('');
        expect(tpl.description.trim()).not.toBe('');
        expect(unfilledBlanks(tpl.body).length).toBeGreaterThan(0);
        // Unfilled, a template is already within ~2x of its target at a normal pace.
        const secs = estimateSpeakingSeconds(tpl.body, 150);
        expect(secs).toBeLessThanOrEqual(tpl.targetSec * 1.5);
        expect(countWords(tpl.body)).toBeGreaterThan(15);
      }
    }
    expect(templateById('he', 'review')?.title).toBe('ביקורת כנה');
    expect(templateById('de', 'review')?.title).toBe('Ehrliche Bewertung');
    expect(templateById('en', 'nope')).toBeUndefined();
  });

  it('has its own templates for every UI language', () => {
    expect([...UI_LANGUAGES].sort()).toEqual([...LANGUAGES].sort());
    for (const lang of UI_LANGUAGES.filter((l) => l !== 'en')) expect(templatesFor(lang)).not.toBe(templatesFor('en'));
  });

  it('keeps each translation structurally identical to English', () => {
    const en = templatesFor('en');
    for (const lang of LANGUAGES) {
      templatesFor(lang).forEach((tpl, i) => {
        const source = en[i]!;
        const where = `${lang}/${tpl.id}`;
        expect({ where, targetSec: tpl.targetSec }).toEqual({ where, targetSec: source.targetSec });
        expect({ where, blanks: unfilledBlanks(tpl.body).length }).toEqual({ where, blanks: unfilledBlanks(source.body).length });
        expect({ where, paragraphs: paragraphs(tpl.body) }).toEqual({ where, paragraphs: paragraphs(source.body) });
        // Every bracket opens a countable blank (one line, at most 60 characters inside).
        expect({ where, brackets: tpl.body.split('[').length - 1 }).toEqual({ where, brackets: unfilledBlanks(tpl.body).length });
        expect(tpl.body.trim()).not.toBe('');
      });
    }
  });

  it('keeps Hebrew first-person copy gender-neutral', () => {
    // Present-tense first person ("אני עוזר", "אני אוהב") is gendered in Hebrew.
    for (const tpl of templatesFor('he')) expect(tpl.body).not.toMatch(/אני (עוזר|עוזרת|אוהב|אוהבת|משתמש|משתמשת|יודע|יודעת)/);
  });

  it('counts the blanks left to fill in', () => {
    expect(unfilledBlanks('Stop [the mistake] — do [this] instead.')).toEqual(['the mistake', 'this']);
    expect(unfilledBlanks('No blanks here.')).toEqual([]);
    expect(unfilledBlanks('Brackets [across\nlines] or [] are not blanks.')).toEqual([]);
  });

  it('does not count footnotes, checkboxes or Markdown links in pasted text as blanks', () => {
    expect(unfilledBlanks('As shown in studies [1] and [12], or [3, 4].')).toEqual([]);
    expect(unfilledBlanks('- [ ] buy milk\n- [x] call mom\n- [X] done')).toEqual([]);
    expect(unfilledBlanks('Read [the guide](https://example.com) first.')).toEqual([]);
    expect(unfilledBlanks('Spaced [ the mistake ] is not a blank.')).toEqual([]);
    expect(unfilledBlanks('Real [x-factor] and [topic] next to a footnote [2].')).toEqual(['x-factor', 'topic']);
    // A wikilink pasted from Obsidian or a wiki: the inner pair is not a blank.
    expect(unfilledBlanks('See [[Page]] and [[Page|Alias]], then fill [this].')).toEqual(['this']);
  });

  it('still counts every bracket of every built-in template as a blank', () => {
    for (const lang of LANGUAGES) {
      for (const tpl of templatesFor(lang)) {
        const where = `${lang}/${tpl.id}`;
        const all = [...tpl.body.matchAll(/\[([^\]\n]*)\]/g)].map((m) => m[1]);
        expect(all.length).toBeGreaterThan(0);
        expect({ where, blanks: unfilledBlanks(tpl.body) }).toEqual({ where, blanks: all });
      }
    }
  });
});
