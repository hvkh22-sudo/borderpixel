import { en } from '../en';
import { he } from '../he';
import { currentLanguage, formatClock, formatDuration, isRtl, setLanguage, strings, t, type TKey } from '../i18n';

/** Every leaf path of a strings tree; arrays are walked by index. */
function leafPaths(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  if (node && typeof node === 'object') {
    return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => leafPaths(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

function at(node: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((n, p) => (n && typeof n === 'object' ? (n as Record<string, unknown>)[p] : undefined), node);
}

// With a singular form ("one||many") the plural form carries the full placeholder set; a singular
// form may spell the number out ("1 script", "מילה אחת").
const placeholders = (s: string) => (s.split('||').pop()!.match(/\{\w+\}/g) ?? []).sort();

describe('i18n', () => {
  afterEach(() => setLanguage('en'));

  it('translates and interpolates', () => {
    expect(t('common.done')).toBe('Done');
    expect(t('editor.stats', { words: 12, duration: '5s' })).toBe('12 words · ~5s');
    expect(t('paywall.perMonth', {})).toBe('{price}/month');
  });

  it('falls back to English for unknown languages', () => {
    setLanguage('xx-YY');
    expect(t('common.done')).toBe('Done');
    expect(isRtl()).toBe(false);
  });

  it('formats durations and clocks', () => {
    expect(formatDuration(42)).toBe('42s');
    expect(formatDuration(125)).toBe('2m 5s');
    expect(formatClock(65_400)).toBe('1:05');
  });

  it('translates and interpolates in Hebrew', () => {
    setLanguage('he-IL');
    expect(currentLanguage()).toBe('he');
    expect(t('common.done')).toBe('סיום');
    expect(t('editor.stats', { words: 12, duration: '5 שנ׳' })).toBe('12 מילים · כ-5 שנ׳');
    expect(t('paywall.perMonth', { price: '₪19.90' })).toBe('₪19.90 לחודש');
    expect(formatDuration(125)).toBe('2 דק׳ 5 שנ׳');
    expect(strings().help.faq).toHaveLength(en.help.faq.length);
  });

  it('marks Hebrew as RTL, including the legacy Android code', () => {
    setLanguage('he');
    expect(isRtl()).toBe(true);
    setLanguage('iw');
    expect(currentLanguage()).toBe('he');
    expect(isRtl()).toBe(true);
    setLanguage('en-US');
    expect(isRtl()).toBe(false);
  });

  it('has every English key in Hebrew, with the same placeholders', () => {
    const enPaths = leafPaths(en);
    expect(enPaths.length).toBeGreaterThan(100);
    expect(leafPaths(he).sort()).toEqual([...enPaths].sort());
    for (const path of enPaths) {
      const enValue = at(en, path) as string;
      const heValue = at(he, path);
      expect(typeof heValue).toBe('string');
      expect({ path, placeholders: placeholders(heValue as string) }).toEqual({ path, placeholders: placeholders(enValue) });
      // Untranslated copies slip through types; only brand/platform names and empty strings may match.
      if (enValue === heValue && enValue !== '') {
        expect(['common.pro', 'editor.aiImprove', 'studio.toolHints.platform', 'paywall.title', 'subscription.pro', 'captions.style.bold', 'presets.vertical', 'presets.youtube', 'studio.title', 'diagnostics.aiStudio']
          .concat(Object.keys(en.platform).map((k) => `platform.${k}`))).toContain(path);
      }
    }
  });
});

describe('plural forms (singular||plural)', () => {
  afterEach(() => setLanguage('en'));

  it('uses the singular form only for exactly 1', () => {
    setLanguage('en');
    expect(t('common.words', { n: 1 })).toBe('1 word');
    expect(t('common.words', { n: 0 })).toBe('0 words');
    expect(t('common.words', { n: 2 })).toBe('2 words');
    expect(t('folders.chipLabel', { name: 'Work', n: 1 })).toBe('Work, 1 script');
    expect(t('folders.chipLabel', { name: 'Work', n: 5 })).toBe('Work, 5 scripts');
    expect(t('home.recovered', { n: 1 })).toBe('1 unsaved take was recovered');
  });

  it('works in Hebrew, where the singular has no number', () => {
    setLanguage('he');
    expect(t('common.words', { n: 1 })).toBe('מילה אחת');
    expect(t('common.words', { n: 3 })).toBe('3 מילים');
  });

  it('never shows the separator, whatever the parameters', () => {
    const walk = (node: unknown, path: string[]): string[] =>
      typeof node === 'string' ? (node.includes('||') ? [path.join('.')] : []) : node && typeof node === 'object' && !Array.isArray(node) ? Object.entries(node).flatMap(([k, v]) => walk(v, [...path, k])) : [];
    for (const lang of ['en', 'he']) {
      setLanguage(lang);
      for (const key of walk(strings(), [])) {
        for (const n of [0, 1, 2, 11]) expect(t(key as TKey, { n, name: 'x' })).not.toContain('||');
        expect(t(key as TKey)).not.toContain('||');
      }
    }
  });
});
