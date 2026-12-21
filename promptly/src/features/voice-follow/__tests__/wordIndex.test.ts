/*
 * The record screen asks "how many words are left after this offset?" on every render of a
 * Voice Follow take. buildWordIndex precomputes the answer once per script; countWordsFrom must
 * give exactly what countWords(script.slice(offset)) gives, for every offset.
 */
import { buildWordIndex, countWords, countWordsFrom, tokenize } from '../text';

const SCRIPTS: Record<string, string> = {
  english: "Hello and welcome to the channel. Today we're talking about cameras, lights and sound — don't skip it!",
  hebrew: 'שָׁלוֹם לכולם, היום נדבר על מצלמות. צה״ל ו־ת׳ אחת עשרה וחמש עשרים וחמש',
  cjk: '大家好，今天我想和大家分享三个简单的习惯。皆さん、こんにちは。今日は3つの習慣を紹介します。abc漢字def',
  thai: 'สวัสดีทุกคน\u200Bวันนี้ผมอยากแบ่งปันนิสัยง่ายๆ สามอย่าง ພາສາລາວ ភាសាខ្មែរ မြန်မာ',
  numbers: 'twenty five people paid 1,000.50 dollars on 3.14 days; fifteen 15 twenty-five 25 hundred 1,2,3',
  marks: 'Read this // slowly, then **this** and a pro\u00ADgram ـ ـــ here\u200Bthere e\u0301te\u0301 a\u200Db // //',
  mixed: '  \n Start\t终わり 123abc   ',
  empty: '',
};

/** countWords as it was before word units became integers (float sum, rounded at the end). */
function floatCountWords(text: string): number {
  const cjkRe = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/gu;
  const seaRe = /(?=\p{L})[\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF]/gu;
  let words = 0;
  for (const token of tokenize(text, { mergeNumbers: false })) {
    const raw = text.slice(token.start, token.end);
    const cjk = raw.match(cjkRe)?.length ?? 0;
    const sea = raw.match(seaRe)?.length ?? 0;
    if (cjk === 0 && sea === 0) {
      words += 1;
      continue;
    }
    const rest = [...raw.replace(cjkRe, '').replace(seaRe, '')].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
    words += Math.max(1, cjk * 0.6 + sea / 3.5 + (rest > 0 ? 1 : 0));
  }
  return Math.round(words);
}

function check(text: string) {
  const index = buildWordIndex(text);
  const offsets = new Set<number>([-5, text.length + 3]);
  for (let i = 0; i <= text.length; i++) offsets.add(i);
  for (const offset of offsets) {
    const clamped = Math.max(0, Math.min(text.length, offset));
    expect([offset, countWordsFrom(index, offset)]).toEqual([offset, countWords(text.slice(clamped))]);
  }
}

describe('countWordsFrom (precomputed words left after an offset)', () => {
  it.each(Object.keys(SCRIPTS))('equals countWords(script.slice(offset)) at every offset: %s', (name) => {
    check(SCRIPTS[name]!);
  });

  it('equals countWords at every token boundary of a long mixed script', () => {
    const text = Array.from({ length: 6 }, () => Object.values(SCRIPTS).join(' ')).join('\n');
    const index = buildWordIndex(text);
    const offsets = new Set<number>([0, text.length]);
    for (const tok of tokenize(text, { mergeNumbers: false })) {
      offsets.add(tok.start);
      offsets.add(tok.end);
    }
    for (const offset of offsets) expect([offset, countWordsFrom(index, offset)]).toEqual([offset, countWords(text.slice(offset))]);
  });

  it.each(Object.keys(SCRIPTS))('countWords gives the same totals as before (no shown value changes): %s', (name) => {
    const text = SCRIPTS[name]!;
    for (let i = 0; i <= text.length; i++) expect([i, countWords(text.slice(i))]).toEqual([i, floatCountWords(text.slice(i))]);
  });

  it('counts the whole script from 0 and nothing from the end', () => {
    const text = SCRIPTS.english!;
    const index = buildWordIndex(text);
    expect(countWordsFrom(index, 0)).toBe(countWords(text));
    expect(countWordsFrom(index, text.length)).toBe(0);
    expect(countWordsFrom(index, NaN)).toBe(countWords(text));
  });
});
