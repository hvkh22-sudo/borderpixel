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

describe('scripts written without spaces', () => {
  const slices = (text: string) => tokenize(text).map((t) => text.slice(t.start, t.end));

  it('splits Han and kana into one token per character, with exact offsets', () => {
    expect(slices('Hello 大家好，world')).toEqual(['Hello', '大', '家', '好', 'world']);
    expect(slices('今日は3つの習慣を紹介します。')).toEqual(['今', '日', 'は', '3', 'つ', 'の', '習', '慣', 'を', '紹', '介', 'し', 'ま', 'す']);
    expect(slices('iPhone的2024年')).toEqual(['iPhone', '的', '2024', '年']);
    expect(tokenize('大家好').map((t) => t.index)).toEqual([0, 1, 2]);
  });

  it('splits Thai, Lao, Khmer and Burmese into one token per letter with its marks', () => {
    expect(slices('สวัสดีครับ')).toEqual(['ส', 'วั', 'ส', 'ดี', 'ค', 'รั', 'บ']);
    // Lao vowel letters such as ະ and າ are letters, not marks: a token each.
    expect(slices('ສະບາຍດີ')).toEqual(['ສ', 'ະ', 'ບ', 'າ', 'ຍ', 'ດີ']);
    // A Khmer or Burmese subscript consonant (after the coeng or virama sign) stays with the letter it hangs under.
    expect(slices('ខ្មែរ')).toEqual(['ខ្មែ', 'រ']);
    expect(slices('မင်္ဂလာ')).toEqual(['မ', 'င်္ဂ', 'လာ']);
  });

  it('keeps counting words the same way (timing does not change)', () => {
    expect(countWords('大家好，今天我想和大家分享三个简单的习惯，这些习惯改变了我录制视频的方式。')).toBe(20);
    expect(countWords('皆さん、こんにちは。今日は3つの習慣を紹介します。')).toBe(14);
    expect(countWords('สวัสดีทุกคน วันนี้ผมอยากแบ่งปันนิสัยง่ายๆ')).toBe(8);
  });
});

describe('apostrophe look-alikes and Eastern Arabic digits', () => {
  it('joins contractions typed with an acute accent, backtick, left quote or modifier apostrophe', () => {
    const variants = ['don´t', 'don`t', 'don‘t', 'don\u02BCt', 'don\u201Bt', "don't", 'don’t'];
    for (const v of variants) {
      expect([v, norms(`${v} stop`)]).toEqual([v, ['dont', 'stop']]);
      expect([v, normalizeWord(v)]).toEqual([v, 'dont']);
    }
    // Quotes around a word are not part of it.
    expect(norms('‘hello’ `there`')).toEqual(['hello', 'there']);
  });

  it('reads Arabic-Indic and Persian digits as the same number', () => {
    expect(normalizeWord('٣٠')).toBe('30');
    // U+066A (Arabic percent sign) is not a digit: it must not turn into '10'.
    expect(normalizeWord('٪')).not.toBe('10');
    expect(normalizeWord('٥٠٪')).not.toBe('5010');
    expect(normalizeWord('۳۰')).toBe('30');
    expect(norms('٣٠ يوما و ۱۵ دقيقة')).toEqual(['30', 'يوما', 'و', '15', 'دقيقة']);
    expect(norms('١٬٠٠٠ and 1,000')).toEqual(['1000', 'and', '1000']);
  });
});
