/*
 * The Voice Follow cursor counts tokenize() tokens: one per word in spaced scripts, but one per Han or
 * kana character and one per Thai-family letter in unspaced ones. Timing (duration estimates, Timed
 * scroll speed, the learned pace) counts countWords units. cumulativeTokenWords converts the first
 * into the second, so a cursor delta can be read as words.
 */
import { countWords, cumulativeTokenWords, tokenize, wordsThroughToken } from '../text';

const SCRIPTS: Record<string, string> = {
  en: "Hello and welcome to the channel. Today we're talking about cameras, lights and sound — don't skip it!",
  he: 'שָׁלוֹם לכולם, היום נדבר על מצלמות. צה״ל ו־ת׳ אחת עשרה וחמש עשרים וחמש',
  zh: '大家好，今天我想和大家分享三个简单的习惯。第一，每天早上喝一杯水。第二，散步二十分钟。',
  ja: '皆さん、こんにちは。今日は3つの習慣を紹介します。毎朝コーヒーを飲みます。',
  th: 'สวัสดีทุกคน\u200Bวันนี้ผมอยากแบ่งปันนิสัยง่ายๆ สามอย่าง ພາສາລາວ ភាសាខ្មែរ မြန်မာ',
  mixed: '  \n Start\t终わり 123abc   iPhone是好手机 abc漢字def 我 ',
  numbers: 'twenty five people paid 1,000.50 dollars; fifteen 15 twenty-five',
};

describe('cumulativeTokenWords (cursor tokens → countWords units)', () => {
  it.each(Object.keys(SCRIPTS))('has one strictly increasing entry per token and ends at countWords: %s', (name) => {
    const text = SCRIPTS[name]!;
    const cumulative = cumulativeTokenWords(text);
    expect(cumulative).toHaveLength(tokenize(text).length);
    for (let i = 1; i < cumulative.length; i++) expect(cumulative[i]!).toBeGreaterThan(cumulative[i - 1]!);
    expect(Math.abs(cumulative[cumulative.length - 1]! - countWords(text))).toBeLessThanOrEqual(0.5);
  });

  it('is the token count for spaced scripts (cursor deltas unchanged)', () => {
    const text = SCRIPTS.en!;
    expect(cumulativeTokenWords(text)).toEqual(tokenize(text).map((_, i) => i + 1));
  });

  it('weighs Han as 0.6 words a character and Latin words as one word each in mixed text', () => {
    const text = 'Hello 世界 again 中文字';
    // Tokens: Hello, 世, 界, again, 中, 文, 字.
    const c = cumulativeTokenWords(text);
    expect(c).toHaveLength(7);
    [1, 1.6, 2.2, 3.2, 3.8, 4.4, 5].forEach((w, i) => expect(c[i]).toBeCloseTo(w, 10));
    expect(countWords(text)).toBe(5);
  });

  it('spreads a mixed Latin+Han word over its tokens and keeps its countWords weight', () => {
    // "abc漢字def" is one word match: countWords weighs it 2 × 0.6 + 1 = 2.2 words.
    const c = cumulativeTokenWords('abc漢字def 我');
    expect(c).toHaveLength(5);
    expect(c[3]).toBeCloseTo(2.2, 10);
    // A lone Han character between spaces counts one whole word, as countWords does.
    expect(c[4]).toBeCloseTo(3.2, 10);
  });

  it('counts a merged two-word number as both words', () => {
    // tokenize merges "twenty five" into one token "25".
    const c = cumulativeTokenWords('twenty five people');
    expect(c).toEqual([2, 3]);
  });

  it('reads a cursor as words through that token (none before the first)', () => {
    const c = cumulativeTokenWords('Hello 世界');
    expect(wordsThroughToken(c, -1)).toBe(0);
    expect(wordsThroughToken(c, 0)).toBe(1);
    expect(wordsThroughToken(c, 2)).toBeCloseTo(2.2, 10);
    expect(wordsThroughToken(c, 99)).toBeCloseTo(2.2, 10);
    expect(wordsThroughToken([], 3)).toBe(0);
  });
});
