import { countWords, normalizeWord, tokenize, wordSimilarity } from '../text';

const norms = (t: string) => tokenize(t).map((x) => x.norm);

describe('Arabic tatweel and invisible format characters', () => {
  it('a word stretched with tatweel matches its plain spelling', () => {
    expect(normalizeWord('كـتـب')).toBe('كتب');
    expect(wordSimilarity(normalizeWord('كـتـب'), normalizeWord('كتب'))).toBe(1);
    expect(norms('هذا كـتـاب جميـــل')).toEqual(norms('هذا كتاب جميل'));
  });

  it('a soft hyphen or zero-width character inside a word does not split or change it', () => {
    expect(norms('pro\u00ADgram')).toEqual(['program']);
    expect(normalizeWord('pro\u00ADgram')).toBe('program');
    expect(norms('word\u2060joined, zero\u200Dwidth, non\u200Cjoiner, bom\uFEFFword')).toEqual(['wordjoined', 'zerowidth', 'nonjoiner', 'bomword']);
    expect(countWords('a pro\u00ADgram here')).toBe(3);
    const text = 'my pro\u00ADgram';
    const t = tokenize(text);
    expect(t.map((x) => text.slice(x.start, x.end))).toEqual(['my', 'pro\u00ADgram']);
  });

  it('a zero-width space still separates words, and emoji joiners stay out of words', () => {
    expect(norms('one\u200Btwo')).toEqual(['1', '2']);
    expect(norms('hi \u{1F468}\u200D\u{1F469}\u200D\u{1F467} there')).toEqual(['hi', 'there']);
    expect(norms('hi\u200D \u00ADthere')).toEqual(['hi', 'there']);
  });
});
