import { detectDirection, scriptTextAlign } from '../textDirection';

describe('detectDirection', () => {
  it('detects Hebrew and Arabic as RTL', () => {
    expect(detectDirection('שלום לכולם')).toBe('rtl');
    expect(detectDirection('مرحبا بالعالم')).toBe('rtl');
  });

  it('detects Latin and other scripts as LTR', () => {
    expect(detectDirection('Hello world')).toBe('ltr');
    expect(detectDirection('Привет')).toBe('ltr');
    expect(detectDirection('こんにちは')).toBe('ltr');
  });

  it('uses the first strong character, skipping neutrals', () => {
    expect(detectDirection('  123, — "שלום" and hello')).toBe('rtl');
    expect(detectDirection('🎬 1. Hello שלום')).toBe('ltr');
    expect(detectDirection('\n\n2024 — TikTok טיפים')).toBe('ltr');
    // Hebrew punctuation (maqaf, geresh) and niqqud are not strong.
    expect(detectDirection('־׳ Go')).toBe('ltr');
  });

  it('falls back when there is no strong character', () => {
    expect(detectDirection('')).toBe('ltr');
    expect(detectDirection('123 !?')).toBe('ltr');
    expect(detectDirection('', 'rtl')).toBe('rtl');
    expect(detectDirection('Hi', 'rtl')).toBe('ltr');
  });
});

describe('scriptTextAlign', () => {
  it('keeps center', () => {
    expect(scriptTextAlign('center', 'rtl', true)).toBe('center');
    expect(scriptTextAlign('center', 'ltr', false)).toBe('center');
  });

  it('maps "left" to the start edge of the script, compensating for RN swapping in RTL layouts', () => {
    expect(scriptTextAlign('left', 'ltr', false)).toBe('left');
    expect(scriptTextAlign('left', 'rtl', false)).toBe('right');
    // RN renders 'left' as physical right inside an RTL layout, and vice versa.
    expect(scriptTextAlign('left', 'rtl', true)).toBe('left');
    expect(scriptTextAlign('left', 'ltr', true)).toBe('right');
  });
});

describe('majorityDirection (captions)', () => {
  const { majorityDirection } = require('../textDirection') as typeof import('../textDirection');
  it('reads a Hebrew caption that starts with a Latin word as right-to-left', () => {
    expect(majorityDirection('iPhone חדש עם מצלמה טובה')).toBe('rtl');
    expect(majorityDirection('Hello world שלום')).toBe('ltr');
    expect(majorityDirection('123 !')).toBe('ltr');
  });
});

describe('majorityDirection (script base direction for the prompter and the editor)', () => {
  const { majorityDirection, MAJORITY_SAMPLE_LETTERS } = require('../textDirection') as typeof import('../textDirection');

  it('reads a Hebrew or Arabic script that opens with a Latin title as right-to-left', () => {
    expect(majorityDirection('Camfident: שלום לכולם וברוכים הבאים לסרטון החדש')).toBe('rtl');
    expect(majorityDirection('YouTube Shorts\n\nמה שלומכם? היום נדבר על תאורה')).toBe('rtl');
    expect(majorityDirection('Camfident: مرحبا بكم في قناتنا اليوم')).toBe('rtl');
  });

  it('reads a mostly English script that opens with a Hebrew word as left-to-right', () => {
    expect(majorityDirection('שלום! Today we are going to talk about lighting for video.')).toBe('ltr');
  });

  it('leaves single-script text unchanged', () => {
    expect(majorityDirection('שלום לכולם')).toBe('rtl');
    expect(majorityDirection('مرحبا بالعالم')).toBe('rtl');
    expect(majorityDirection('Hello world')).toBe('ltr');
    expect(majorityDirection('Привет мир')).toBe('ltr');
  });

  it('falls back like detectDirection for empty text', () => {
    expect(majorityDirection('')).toBe('ltr');
    expect(majorityDirection('', 'rtl')).toBe('rtl');
    expect(majorityDirection('   \n\n')).toBe(detectDirection('   \n\n'));
  });

  it('ignores digits, punctuation and emoji, including Hebrew and Arabic punctuation', () => {
    // Many neutrals before a short Hebrew word: only the letters count.
    expect(majorityDirection('2024 — 100% !!! ??? 🎬🎬🎬 1234567890 שלום')).toBe('rtl');
    // Maqaf, geresh, Arabic comma/semicolon/question mark and Arabic-Indic digits are not letters.
    expect(majorityDirection('Hi ־׳״ ،؛؟ ٠١٢٣٤٥٦٧٨٩')).toBe('ltr');
    expect(majorityDirection('123 !?')).toBe('ltr');
    expect(majorityDirection('123 !?', 'rtl')).toBe('rtl');
  });

  it('breaks a tie with the first strong letter', () => {
    expect(majorityDirection('ab אב')).toBe('ltr');
    expect(majorityDirection('אב ab')).toBe('rtl');
  });

  it('counts a bounded sample of letters so long scripts stay cheap per keystroke', () => {
    expect(majorityDirection('x'.repeat(MAJORITY_SAMPLE_LETTERS) + 'ש'.repeat(MAJORITY_SAMPLE_LETTERS * 2))).toBe('ltr');
  });
});
