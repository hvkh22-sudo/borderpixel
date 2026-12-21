import { countPauses } from '../../teleprompter/marks';
import { countWords, estimateSpeakingSeconds, normalizeWord, speakingSecondsFromWords, tokenize, unspokenTokenMask, wordSimilarity } from '../text';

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

describe('speakingSecondsFromWords', () => {
  // The editor counts words once and derives the duration from that count; the result must stay
  // exactly what estimateSpeakingSeconds gives for the same text.
  const texts = [
    '',
    '   ',
    'Hello',
    'Hello there, creators. This is a short script for a quick video.',
    'Pause here // and again // then finish.',
    '// // //',
    'שלום לכולם, זה תסריט קצר // עם הפסקה אחת.',
    '大家好，今天我们来谈谈如何录制视频。// 然后继续。',
    'Mixed English and 中文 text with עברית // inside.',
    Array.from({ length: 500 }, (_, i) => (i % 40 === 0 ? '//' : `word${i}`)).join(' '),
  ];

  it.each([60, 130, 150, 200])('equals estimateSpeakingSeconds at %i wpm', (wpm) => {
    for (const text of texts) {
      expect(speakingSecondsFromWords(countWords(text), countPauses(text), wpm)).toBe(estimateSpeakingSeconds(text, wpm));
    }
  });

  it('uses the default rate when none is given', () => {
    const text = texts[3]!;
    expect(speakingSecondsFromWords(countWords(text), countPauses(text))).toBe(estimateSpeakingSeconds(text));
  });

  it('is zero with no words, even with pause marks', () => {
    expect(speakingSecondsFromWords(0, 3, 150)).toBe(0);
  });
});

describe('unspokenTokenMask', () => {
  const skipped = (text: string) => {
    const tokens = tokenize(text);
    const mask = unspokenTokenMask(text, tokens);
    return tokens.filter((_, i) => mask[i]).map((t) => text.slice(t.start, t.end));
  };

  it('marks one-line (…) and […] spans, links and emails', () => {
    expect(skipped('Hi (smile) there [SHOT 2: cut] and www.example.com/a or https://x.io/b?c=1 or me@mail.example.org.')).toEqual([
      'smile', 'SHOT', '2', 'cut', 'www', 'example', 'com', 'a', 'https', 'x', 'io', 'b', 'c', '1', 'me', 'mail', 'example', 'org',
    ]);
    expect(skipped('שלום (חיוך) לכולם')).toEqual(['חיוך']);
  });

  it('leaves plain text, multi-line and very long brackets alone', () => {
    expect(skipped('No brackets here.')).toEqual([]);
    expect(skipped('Open (across\nlines) here')).toEqual([]);
    expect(skipped(`A (${'word '.repeat(30)}) b`)).toEqual([]);
  });

  it('marks a whole email address that follows other letters only from its start', () => {
    expect(skipped('Write to me@mail.example.org today')).toEqual(['me', 'mail', 'example', 'org']);
    expect(skipped('写信给我 a.b@mail.example.org 吧')).toEqual(['a', 'b', 'mail', 'example', 'org']);
  });

  it('stays linear on a long unpunctuated Chinese run (no rescans from every letter)', () => {
    // Without an anchor on the email branch, each start position inside the run rescanned it to
    // the end: 3,000 characters took ~0.9 s and 10,500 ~12 s in V8, run when Record opens.
    const text = '我们今天讲这个问题'.repeat(2500);
    const tokens = tokenize(text);
    const t0 = Date.now();
    const mask = unspokenTokenMask(text, tokens);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(mask.every((m) => m === 0)).toBe(true);
  });

  it('does not change the tokens or their offsets', () => {
    const text = 'The app (which is free) works.';
    expect(tokenize(text).map((t) => [t.start, t.end])).toEqual([[0, 3], [4, 7], [9, 14], [15, 17], [18, 22], [24, 29]]);
  });
});
