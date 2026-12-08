import { countWords, estimateSpeakingSeconds } from '../../voice-follow/text';
import { templateById, templatesFor, unfilledBlanks } from '../templates';

describe('script templates', () => {
  it('has the same templates, in the same order, in every language', () => {
    const ids = templatesFor('en').map((t) => t.id);
    expect(ids).toHaveLength(8);
    expect(templatesFor('he').map((t) => t.id)).toEqual(ids);
    expect(templatesFor('xx')).toBe(templatesFor('en'));
    for (const lang of ['en', 'he']) {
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
    expect(templateById('en', 'nope')).toBeUndefined();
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
});
