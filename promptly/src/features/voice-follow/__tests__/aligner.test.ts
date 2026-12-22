import { DEFAULT_ALIGNER_CONFIG, ScriptAligner } from '../aligner';
import * as text from '../text';
import { tokenize } from '../text';

const SCRIPT = `Hey everyone, welcome back to the channel.
Today I want to show you three simple habits that changed the way I record videos.
First, write your script before you hit record. It sounds obvious, but most creators skip it.
Second, read it out loud once. You will hear the parts that feel awkward.
Third, keep your takes short. Short takes are easier to fix and easier to edit.
If this helped, follow for more tips like this.`;

/** Simulates a recognizer emitting a growing partial hypothesis word by word. */
function speak(aligner: ScriptAligner, words: string[], prefix: string[] = []) {
  const results = [];
  const hyp = [...prefix];
  for (const w of words) {
    hyp.push(w);
    results.push(aligner.update(hyp.join(' ')));
  }
  return { results, hyp };
}

/** The private alignment pass, spied on to count its work. */
type AlignProbe = { align(sims: readonly unknown[], from: number, to: number): unknown };

/**
 * Deterministic work counters for the performance tests (wall-clock budgets fail on a loaded CI
 * runner): `comparisons` counts word-similarity computations (text.wordSimilarity, the edit-distance
 * call the similarity cache exists to avoid) and `cells` counts alignment DP cells, tail words times
 * script words searched, summed over every align() pass.
 */
function measureWork(run: () => void): { comparisons: number; cells: number } {
  const similarity = jest.spyOn(text, 'wordSimilarity');
  const align = jest.spyOn(ScriptAligner.prototype as unknown as AlignProbe, 'align');
  try {
    run();
    const cells = align.mock.calls.reduce((sum, [sims, from, to]) => sum + sims.length * Math.max(0, to - from), 0);
    return { comparisons: similarity.mock.calls.length, cells };
  } finally {
    similarity.mockRestore();
    align.mockRestore();
  }
}

/** Distinct normalized words in a text: each is compared at most once with each distinct script word. */
const distinctWords = (words: readonly string[]) => new Set(tokenize(words.join(' ')).map((t) => t.norm)).size;

const { tailWords: TAIL, backWindow, forwardWindow } = DEFAULT_ALIGNER_CONFIG;
/** Script words the local search covers around the cursor. */
const LOCAL_WINDOW = backWindow + 1 + forwardWindow;

function scriptWords(from: number, to: number): string[] {
  return tokenize(SCRIPT)
    .slice(from, to)
    .map((t) => SCRIPT.slice(t.start, t.end));
}

describe('ScriptAligner', () => {
  it('follows a speaker reading the script exactly', () => {
    const a = new ScriptAligner(SCRIPT);
    const words = scriptWords(0, 30);
    const { results } = speak(a, words);
    expect(a.cursor).toBe(29);
    // Monotonic: never moves backwards while reading normally.
    for (let i = 1; i < results.length; i++) {
      expect(results[i]!.cursor).toBeGreaterThanOrEqual(results[i - 1]!.cursor);
    }
    // Never more than 2 words behind the speaker after warm-up.
    results.forEach((r, i) => {
      if (i >= 2) expect(i - r.cursor).toBeLessThanOrEqual(2);
    });
  });

  it('reacts on the first spoken word', () => {
    const a = new ScriptAligner(SCRIPT);
    const r = a.update('hey');
    expect(r.kind).toBe('advance');
    expect(r.cursor).toBe(0);
  });

  it('tolerates recognition errors', () => {
    const a = new ScriptAligner(SCRIPT);
    const words = scriptWords(0, 20);
    words[5] = 'chanel'; // misspelling
    words[9] = 'wanna'; // wrong word
    words[14] = 'symbol'; // wrong word
    speak(a, words);
    expect(a.cursor).toBeGreaterThanOrEqual(18);
  });

  it('holds position during silence and repeated hypotheses', () => {
    const a = new ScriptAligner(SCRIPT);
    const { hyp } = speak(a, scriptWords(0, 10));
    const before = a.cursor;
    for (let i = 0; i < 5; i++) expect(a.update(hyp.join(' ')).kind).toBe('hold');
    expect(a.cursor).toBe(before);
  });

  it('does not jump backward when the speaker repeats a phrase', () => {
    const a = new ScriptAligner(SCRIPT);
    const { hyp } = speak(a, scriptWords(0, 22));
    const before = a.cursor;
    // Speaker stumbles and repeats the last three words.
    const { results } = speak(a, scriptWords(19, 22), hyp);
    results.forEach((r) => expect(r.cursor).toBeGreaterThanOrEqual(before));
  });

  it('jumps forward when the speaker skips a sentence, after confirmation', () => {
    const a = new ScriptAligner(SCRIPT);
    const tokens = tokenize(SCRIPT);
    const secondIdx = tokens.findIndex((t) => t.norm === 'second');
    const { hyp } = speak(a, scriptWords(0, 20));
    expect(a.cursor).toBe(19);
    // Skip directly to "Second, read it out loud once…"
    const { results } = speak(a, scriptWords(secondIdx, secondIdx + 6), hyp);
    expect(a.cursor).toBe(secondIdx + 5);
    expect(results.some((r) => r.kind === 'jump')).toBe(true);
  });

  it('does not step ahead on one coincidental word in off-script talk', () => {
    // Found by the benchmark (benchmark/harness.ts, "riffs"): words already read sit in the tail,
    // and used to count as evidence, so one word a few places ahead moved the prompter there.
    const a = new ScriptAligner(SCRIPT);
    const read = scriptWords(0, 8); // "Hey everyone, welcome back to the channel. Today"
    const { hyp } = speak(a, read);
    expect(a.cursor).toBe(7);
    // Off-script: "um" and then "show", four words ahead ("Today I want to show").
    speak(a, ['um', 'show'], hyp);
    expect(a.cursor).toBe(7);
  });

  it('still steps over a missed word or two once new words confirm it', () => {
    const a = new ScriptAligner(SCRIPT);
    const { hyp } = speak(a, scriptWords(0, 8));
    // The recognizer missed "I want": the next two words confirm the step.
    speak(a, scriptWords(10, 12), hyp);
    expect(a.cursor).toBe(11);
  });

  it('ignores a single coincidental far match', () => {
    const a = new ScriptAligner(SCRIPT);
    speak(a, scriptWords(0, 12));
    const before = a.cursor;
    // "short" appears far ahead; one word must not trigger a jump.
    a.update('um short');
    expect(a.cursor).toBe(before);
  });

  it('moves back only when the speaker clearly restarts an earlier passage', () => {
    const a = new ScriptAligner(SCRIPT);
    const { hyp } = speak(a, scriptWords(0, 40));
    expect(a.cursor).toBe(39);
    a.resetUtterance();
    const { results } = speak(a, scriptWords(14, 22));
    expect(results.some((r) => r.kind === 'back')).toBe(true);
    expect(a.cursor).toBe(21);
    expect(hyp.length).toBe(40);
  });

  it('prefers the nearest occurrence of a phrase repeated in the script', () => {
    const script = 'easier to fix and easier to edit and then easier to fix again';
    const a = new ScriptAligner(script);
    speak(a, ['easier', 'to', 'fix']);
    expect(a.cursor).toBe(2);
  });

  it('handles an empty script and empty hypotheses', () => {
    const a = new ScriptAligner('');
    expect(a.update('hello there').kind).toBe('hold');
    const b = new ScriptAligner(SCRIPT);
    expect(b.update('').kind).toBe('hold');
    expect(b.cursor).toBe(-1);
  });

  it('supports manual override and maps characters to words', () => {
    const a = new ScriptAligner(SCRIPT);
    const idx = a.wordIndexAtChar(SCRIPT.indexOf('Second'));
    a.setCursor(idx);
    expect(a.tokens[a.cursor]!.norm).toBe('second');
    expect(a.charOffsetForCursor()).toBe(SCRIPT.indexOf('Second') + 'Second'.length);
  });

  it('works with non-Latin scripts (Hebrew)', () => {
    const script = 'שלום לכולם וברוכים הבאים לערוץ שלי היום נדבר על הקלטה';
    const a = new ScriptAligner(script);
    speak(a, ['שלום', 'לכולם', 'וברוכים', 'הבאים']);
    expect(a.cursor).toBe(3);
  });

  it('completes the full script under a noisy simulation', () => {
    const a = new ScriptAligner(SCRIPT);
    const all = scriptWords(0, a.wordCount);
    // Deterministic noise: drop every 9th word, corrupt every 7th.
    const noisy = all
      .filter((_, i) => i % 9 !== 8)
      .map((w, i) => (i % 7 === 6 ? `${w}x` : w));
    let hyp: string[] = [];
    // Recognizer restarts its utterance every 25 words.
    for (let i = 0; i < noisy.length; i++) {
      if (i % 25 === 0) {
        hyp = [];
        a.resetUtterance();
      }
      hyp.push(noisy[i]!);
      a.update(hyp.join(' '));
    }
    expect(a.cursor).toBeGreaterThanOrEqual(a.wordCount - 3);
  });

  it('accepts a large chunk delivered at once (final-only recognizers)', () => {
    const a = new ScriptAligner(SCRIPT);
    a.update(scriptWords(0, 12).join(' '));
    expect(a.cursor).toBe(11);
  });

  it('keeps per-update cost low on a long script', () => {
    const long = Array.from({ length: 60 }, () => SCRIPT).join('\n');
    const a = new ScriptAligner(long);
    const words = long.split(/\s+/).slice(0, 600);
    const work = measureWork(() => {
      const hyp: string[] = [];
      for (const w of words) {
        hyp.push(w);
        if (hyp.length > 30) hyp.shift();
        a.update(hyp.join(' '));
      }
    });
    expect(a.wordCount).toBeGreaterThan(4000);
    // Reading in order searches only the window around the cursor: never the rest of the script.
    expect(work.cells).toBeLessThanOrEqual(words.length * TAIL * LOCAL_WINDOW);
    // Each spoken word is compared with each distinct script word at most once (similarity cache).
    expect(work.comparisons).toBeLessThanOrEqual(distinctWords(words) * distinctWords([long]));
    expect(a.cursor).toBeGreaterThan(550);
  });

  it('does not widen the step when the recognizer revises to fewer words', () => {
    const a = new ScriptAligner(SCRIPT);
    speak(a, scriptWords(0, 10));
    expect(a.cursor).toBe(9);
    // iOS resends a shorter, revised transcript whose tail is 9 words ahead:
    // that is a jump and must be confirmed, not accepted as normal progress.
    const revised = scriptWords(10, 19).join(' ');
    const first = a.update(revised);
    expect(first.kind).toBe('hold');
    expect(a.cursor).toBe(9);
    // A fresh utterance with the same words is a legitimate final-only chunk.
    a.resetUtterance();
    a.update(revised);
    expect(a.cursor).toBe(18);
  });

  describe('performance on a 10,000-word script', () => {
    const VOCAB = Array.from({ length: 1500 }, (_, i) => `w${i.toString(36)}x${(i * 7919).toString(36)}`);
    const words = Array.from({ length: 10000 }, (_, i) => VOCAB[(i * 7919) % VOCAB.length]!);
    const script = words.join(' ');

    it('bounds the cost of unrelated speech (far search)', () => {
      const unrelated = ['totally', 'unrelated', 'speech', 'about', 'weather', 'tomorrow', 'morning', 'coffee'];
      const a = new ScriptAligner(script);
      const hyp: string[] = [];
      const work = measureWork(() => {
        for (let k = 0; k < 40; k++) {
          hyp.push(`${unrelated[k % unrelated.length]}${k}`);
          a.update(hyp.join(' '));
        }
      });
      expect(a.cursor).toBe(-1);
      // Speech that matches nowhere skips the far search: every update searches only the local window,
      // never the 10,000-word script (a whole-script pass per update is ~75x this bound).
      expect(work.cells).toBeLessThanOrEqual(40 * TAIL * LOCAL_WINDOW);
      // Before the vocabulary/similarity cache every update re-compared its tail with the script
      // (~240 ms per update in Jest); now each spoken word meets each distinct script word once.
      expect(work.comparisons).toBeLessThanOrEqual(distinctWords(hyp) * VOCAB.length);
    });

    it('still finds a far skipped section quickly', () => {
      const far = words.slice(7000, 7008);
      const a = new ScriptAligner(script);
      speak(a, words.slice(0, 5));
      const work = measureWork(() => speak(a, far, words.slice(0, 5)));
      // The vocabulary repeats every 1,500 words; the nearest copy ahead wins.
      expect(a.cursor).toBe(7007 % 1500);
      // The far search reads the script only on the two updates that find the jump and confirm it;
      // every other update searches the window around the cursor (and around the jump's origin).
      expect(work.cells).toBeLessThanOrEqual(2 * TAIL * words.length + far.length * 2 * TAIL * LOCAL_WINDOW);
      // The similarity cache: one comparison per spoken word and distinct script word, not per cell.
      expect(work.comparisons).toBeLessThanOrEqual(distinctWords([...words.slice(0, 5), ...far]) * VOCAB.length);
    });
  });

  describe('far search on a 20,000-word script that never repeats', () => {
    // Deterministic pseudo-random script (mulberry32): a few thousand made-up words plus ~30%
    // common function words, so no 20-word passage occurs twice and the nearest copy cannot help.
    const rand = (() => {
      let s = 0x5eed1234;
      return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    const FUNCTION_WORDS = 'the a of and to in is it that for on with as was at by this be from or are but not have we you they all can will'.split(' ');
    const SYLLABLES = 'ba be bi bo bu ka ke ki ko ku la le li lo lu ma me mi mo mu na ne ni no nu ra re ri ro ru sa se si so su ta te ti to tu va ve vi vo vu za ze zi zo zu'.split(' ');
    const made = new Set<string>();
    while (made.size < 3000) {
      const n = 2 + Math.floor(rand() * 3);
      made.add(Array.from({ length: n }, () => SYLLABLES[Math.floor(rand() * SYLLABLES.length)]).join(''));
    }
    const VOCAB = [...made];
    const words = Array.from({ length: 20000 }, () =>
      rand() < 0.3 ? FUNCTION_WORDS[Math.floor(rand() * FUNCTION_WORDS.length)]! : VOCAB[Math.floor(rand() * VOCAB.length)]!,
    );
    const script = words.join(' ');

    it.each([2000, 8000, 15000])('finds a section skipped to word %i', (start) => {
      const a = new ScriptAligner(script);
      expect(a.wordCount).toBe(20000);
      const { hyp } = speak(a, words.slice(0, 200));
      expect(a.cursor).toBe(199);
      speak(a, words.slice(start, start + 20), hyp);
      expect(a.cursor).toBe(start + 19);
    });

    it('does not jump far on a short coincidental phrase', () => {
      const a = new ScriptAligner(script);
      const { hyp } = speak(a, words.slice(0, 200));
      // Three script words from far ahead inside off-script talk: fewer than a far jump needs.
      const madeUp = (w: string) => !FUNCTION_WORDS.includes(w);
      const at = words.findIndex((w, i) => i > 15000 && madeUp(w) && madeUp(words[i + 1]!) && madeUp(words[i + 2]!));
      speak(a, ['um', 'basically', ...words.slice(at, at + 3), 'honestly', 'whatever', 'okay'], hyp);
      expect(a.cursor).toBe(199);
    });
  });
});

describe('tokenize with combining marks', () => {
  it('keeps Hebrew niqqud and decomposed accents inside their word', () => {
    expect(tokenize('שָׁלוֹם עוֹלָם').map((t) => t.norm)).toEqual(['שלום', 'עולם']);
    expect(tokenize('re\u0301sume\u0301 ready').map((t) => t.norm)).toEqual(['resume', 'ready']);
  });
});

describe('number words and digits', () => {
  const norms = (t: string) => tokenize(t).map((x) => x.norm);
  it('match across spellings', () => {
    expect(norms('fifteen twenty-five ninety 1,000 thousand')).toEqual(['15', '25', '90', '1000', '1000']);
    expect(norms('15 25 90 1000')).toEqual(['15', '25', '90', '1000']);
    expect(norms('ג׳ירפה end. Next')).toEqual(['גירפה', 'end', 'next']);
  });

  it('read Hebrew number words, both genders and spellings', () => {
    expect(norms('שלושה שלוש חמישה חמשה שבע, עשר עשרים שלושים מאה אלף')).toEqual(['3', '3', '5', '5', '7', '10', '20', '30', '100', '1000']);
    expect(norms('שבע עשרה')).toEqual(['17']);
    // "שני" and "שנים" also mean "second" and "years": numbers only inside a compound.
    expect(norms('יום שני לפני שנים')).toEqual(['יום', 'שני', 'לפני', 'שנים']);
  });

  it('merge two-word numbers into one token spanning both words', () => {
    expect(norms('twenty five days')).toEqual(['25', 'days']);
    expect(norms('עשרים וחמש דקות')).toEqual(['25', 'דקות']);
    expect(norms('חמש עשרה דקות, שנים עשר חודשים, אחת עשרה')).toEqual(['15', 'דקות', '12', 'חודשים', '11']);
    expect(norms('עשרים ושלושה')).toEqual(['23']);
    const text = 'after twenty five days';
    const t = tokenize(text);
    expect(t.map((x) => text.slice(x.start, x.end))).toEqual(['after', 'twenty five', 'days']);
    expect(t.map((x) => x.index)).toEqual([0, 1, 2]);
  });

  it('do not merge across punctuation or non-numbers', () => {
    expect(norms('twenty. five')).toEqual(['20', '5']);
    expect(norms('twenty people')).toEqual(['20', 'people']);
    expect(norms('עשרים ושמחה')).toEqual(['20', 'ושמחה']);
    expect(norms('twenty ten')).toEqual(['20', '10']);
  });

  it('a script that says 25 follows a speaker who says the words', () => {
    const a = new ScriptAligner('I tried this for 25 days and my videos got better.');
    speak(a, ['I', 'tried', 'this', 'for', 'twenty', 'five', 'days', 'and']);
    expect(a.cursor).toBe(6);
    const he = new ScriptAligner('לקח לי 15 דקות לצלם את זה.');
    speak(he, ['לקח', 'לי', 'חמש', 'עשרה', 'דקות', 'לצלם']);
    expect(he.cursor).toBe(4);
  });
});

describe('countWords for scripts without spaces', () => {
  const { countWords } = require('../text');
  it('counts word equivalents, not whole phrases', () => {
    expect(countWords('Hello world, 15 times')).toBe(4);
    // ~17 English words; previously counted as 2.
    expect(countWords('大家好，今天我想和大家分享三个简单的习惯，这些习惯改变了我录制视频的方式。')).toBeGreaterThanOrEqual(15);
    // Thai vowel marks are not letters; previously counted as 2.
    expect(countWords('สวัสดีทุกคน วันนี้ผมอยากแบ่งปันนิสัยง่ายๆ สามอย่างที่เปลี่ยนวิธีการอัดวิดีโอของผม')).toBeGreaterThanOrEqual(12);
    expect(countWords('皆さん、こんにちは。今日は3つの習慣を紹介します。')).toBeGreaterThanOrEqual(10);
    expect(countWords('שלום לכולם')).toBe(2);
  });
});

/* Added after mutation testing (docs/testing/mutation-2026-12-08.md): the manual-control API. */
describe('ScriptAligner manual controls', () => {
  it('after a manual move, only speech from then on counts (ignoreSpokenSoFar)', () => {
    const a = new ScriptAligner(SCRIPT);
    const { hyp } = speak(a, scriptWords(0, 6));
    expect(a.cursor).toBe(5);
    // The reader drags the script ahead mid-utterance and carries on reading from there.
    a.setCursor(30);
    a.ignoreSpokenSoFar();
    speak(a, scriptWords(31, 33), hyp);
    expect(a.cursor).toBe(32);
  });

  it('clamps a manual cursor and reports offsets at the edges', () => {
    const a = new ScriptAligner('one two three');
    a.setCursor(99);
    expect(a.cursor).toBe(2);
    expect(a.isComplete).toBe(true);
    expect(a.charOffsetForCursor()).toBe(13);
    a.setCursor(-7);
    expect(a.cursor).toBe(-1);
    expect(a.isComplete).toBe(false);
    expect(a.charOffsetForCursor()).toBe(0);
    expect(a.charOffsetForCursor(0)).toBe(3);
    expect(a.charOffsetForCursor(50)).toBe(13);
  });

  it('maps a character offset to the word before the one starting there', () => {
    const a = new ScriptAligner('  one two three');
    expect(a.wordIndexAtChar(0)).toBe(-1); // before the first word
    expect(a.cursorBeforeChar(0)).toBe(-1);
    expect(a.cursorBeforeChar(2)).toBe(-1); // start of "one": nothing before it
    expect(a.cursorBeforeChar(3)).toBe(0); // inside "one"
    expect(a.cursorBeforeChar(6)).toBe(0); // start of "two"
    expect(a.cursorBeforeChar(7)).toBe(1); // inside "two"
    expect(a.wordIndexAtChar(100)).toBe(2);
  });

  it('an empty script never completes and holds on any speech', () => {
    const a = new ScriptAligner('');
    expect(a.wordCount).toBe(0);
    expect(a.isComplete).toBe(false);
    expect(a.update('hello there').kind).toBe('hold');
    expect(a.cursor).toBe(-1);
  });
});

describe('scripts in other writing systems', () => {
  /** A recognizer for an unspaced language: the transcript grows a few characters at a time, no spaces. */
  function speakChars(aligner: ScriptAligner, spoken: string, step = 2) {
    const chars = [...spoken];
    for (let i = step; i < chars.length + step; i += step) aligner.update(chars.slice(0, Math.min(i, chars.length)).join(''));
  }

  it('follows a Chinese script read character by character', () => {
    const script = '大家好，今天我想和大家分享三个简单的习惯。第一，录制之前先写好脚本。第二，大声读一遍。';
    const a = new ScriptAligner(script);
    expect(a.wordCount).toBe([...script].filter((c) => /\p{L}/u.test(c)).length);
    speakChars(a, '大家好今天我想和大家分享三个简单的习惯');
    expect(script.slice(0, a.charOffsetForCursor())).toBe('大家好，今天我想和大家分享三个简单的习惯');
    a.resetUtterance();
    speakChars(a, '第一录制之前先写好脚本第二大声读一遍', 3);
    expect(a.isComplete).toBe(true);
    expect(a.charOffsetForCursor()).toBe(script.length - 1);
  });

  it('follows a Japanese script mixing kanji and kana', () => {
    const script = '皆さん、こんにちは。今日は動画の撮り方を紹介します。まず台本を書きましょう。';
    const a = new ScriptAligner(script);
    speakChars(a, '皆さんこんにちは今日は動画の撮り方を紹介します');
    expect(script.slice(0, a.charOffsetForCursor())).toBe('皆さん、こんにちは。今日は動画の撮り方を紹介します');
    a.resetUtterance();
    speakChars(a, 'まず台本を書きましょう');
    expect(a.isComplete).toBe(true);
  });

  it('follows a Thai script', () => {
    const script = 'สวัสดีทุกคน วันนี้ผมอยากแบ่งปันนิสัยง่ายๆ สามอย่าง';
    const a = new ScriptAligner(script);
    speakChars(a, 'สวัสดีทุกคนวันนี้ผมอยาก');
    expect(script.slice(0, a.charOffsetForCursor())).toBe('สวัสดีทุกคน วันนี้ผมอยาก');
    speakChars(a, 'สวัสดีทุกคนวันนี้ผมอยากแบ่งปันนิสัยง่ายๆสามอย่าง', 3);
    expect(a.isComplete).toBe(true);
  });

  it('matches a script typed with ´ for the apostrophe against a transcript with \'', () => {
    const script = 'I don´t think it´s ready, but we´re close and you`ll see why.';
    const a = new ScriptAligner(script);
    expect(a.wordCount).toBe(12);
    speak(a, "I don't think it's ready but we're close and you'll see why".split(' '));
    expect(a.isComplete).toBe(true);
  });

  it('matches Arabic-Indic digits in the script against ASCII digits in the transcript', () => {
    const a = new ScriptAligner('انتظرت ٣٠ يوما قبل أن أنشر هذا الفيديو');
    // The number itself must match: a one-word step needs two matched words.
    speak(a, ['انتظرت', '30']);
    expect(a.cursor).toBe(1);
    const b = new ScriptAligner('انتظرت 30 يوما قبل أن أنشر هذا الفيديو');
    speak(b, ['انتظرت', '۳۰']);
    expect(b.cursor).toBe(1);
  });
});

describe('recovering from a far jump onto an ad-lib', () => {
  // ~170 words of body, then a call to action. Creators often say the call to action as an ad-lib
  // early in the take; the aligner used to jump to the last line on it and never come back.
  const BODY = `Hey everyone, welcome back. Today we are going to talk about the morning routine that finally
helped me get my editing done before lunch. It took me almost a year of trial and error, so I hope
this saves you some time. The first thing I do is leave my phone in another room. Not on silent,
not face down, in a different room entirely. The second thing is a short walk around the block
before I open the laptop. Ten minutes outside wakes my brain up far better than coffee does. Third,
I write down the single most important task for the day on a sticky note and put it on the edge of
my screen. If the day goes sideways, at least that one thing gets finished. Fourth, I batch all my
messages into one window after lunch instead of answering them as they arrive. Fifth, I stop working
at the same time every evening, even when I am in the middle of something, because a rested brain
edits faster the next morning. Those five habits changed how much I get done in a week.`;
  const CTA = "Thanks for watching and don't forget to like and subscribe.";
  const SCRIPT_CTA = `${BODY}\n${CTA}`;
  const words = tokenize(SCRIPT_CTA).map((t) => SCRIPT_CTA.slice(t.start, t.end));

  it('comes back to the body after an ad-libbed call to action sent it to the last line', () => {
    expect(words.length).toBeGreaterThan(170);
    const a = new ScriptAligner(SCRIPT_CTA);
    const { hyp } = speak(a, words.slice(0, 18));
    expect(a.cursor).toBe(17);
    // Ad-lib of the closing line, word by word, in the same utterance.
    const adLib = "and don't forget to like and subscribe".split(' ');
    const { hyp: afterAdLib } = speak(a, adLib, hyp);
    // Then back to the body where the speaker left off.
    const { results } = speak(a, words.slice(18, 30), afterAdLib);
    expect(a.cursor).toBeGreaterThanOrEqual(26);
    expect(a.cursor).toBeLessThanOrEqual(29);
    expect(results.some((r) => r.kind === 'back')).toBe(true);
    expect(a.isComplete).toBe(false);
  });

  it('still follows a speaker who really skipped to the closing line', () => {
    const a = new ScriptAligner(SCRIPT_CTA);
    const { hyp } = speak(a, words.slice(0, 18));
    const ctaStart = words.length - tokenize(CTA).length;
    speak(a, words.slice(ctaStart), hyp);
    expect(a.isComplete).toBe(true);
  });
});

describe('a line repeated in the script', () => {
  const REPEATED = 'Say it with me. I am enough. I am enough. I am enough. Now breathe in slowly and hold it.';

  it('moves on to the next copy when each line ends with a final result', () => {
    const a = new ScriptAligner(REPEATED);
    const cursors: number[] = [];
    const lines = [
      ['say it', 'say it with me'],
      ['i am', 'i am enough'],
      ['i am', 'i am enough'],
      ['i am', 'i am enough'],
      ['now breathe', 'now breathe in', 'now breathe in slowly'],
    ];
    for (const partials of lines) {
      for (const p of partials) a.update(p);
      a.resetUtterance();
      cursors.push(a.cursor);
    }
    // say(0) it with me(3) | i am enough(6) | i am enough(9) | i am enough(12) | now breathe in slowly(16)
    expect(cursors).toEqual([3, 6, 9, 12, 16]);
  });

  it('moves on to the next copy with final-only results', () => {
    const a = new ScriptAligner('We will rock you. We will rock you. Then we clap twice.');
    a.update('we will rock you');
    a.resetUtterance();
    expect(a.cursor).toBe(3);
    a.update('we will rock you');
    a.resetUtterance();
    expect(a.cursor).toBe(7);
    a.update('then we clap');
    expect(a.cursor).toBe(10);
  });
});

describe('one coincidental word right after a final result', () => {
  it('does not step ahead on it', () => {
    const a = new ScriptAligner(SCRIPT);
    speak(a, scriptWords(0, 8)); // "... welcome back to the channel. Today"
    a.resetUtterance();
    expect(a.cursor).toBe(7);
    // "show" is four words ahead ("Today I want to show").
    a.update('show');
    expect(a.cursor).toBe(7);
  });

  it('does not step ahead on it after off-script talk', () => {
    const a = new ScriptAligner(SCRIPT);
    speak(a, scriptWords(0, 61)); // "... Short takes are"
    a.resetUtterance();
    expect(a.cursor).toBe(60);
    a.update('now i want to show you the trick');
    a.resetUtterance();
    expect(a.cursor).toBe(60);
    // "and" is four words ahead ("easier to fix and").
    a.update('and');
    expect(a.cursor).toBe(60);
  });

  it('still takes the next word on its own, or one after two missed words', () => {
    const a = new ScriptAligner(SCRIPT);
    speak(a, scriptWords(0, 8));
    a.resetUtterance();
    a.update('i');
    expect(a.cursor).toBe(8);
    // Found by the benchmark: a recognizer restarting its utterance often misses the first words.
    const b = new ScriptAligner(SCRIPT);
    speak(b, scriptWords(0, 8)); // "... Today"
    b.resetUtterance();
    b.update('to'); // "I want" missed
    expect(b.cursor).toBe(10);
  });
});

describe('one result per sentence after a skipped part', () => {
  const STORY =
    'Last year I lost my job and my savings. I had no plan and no idea what to do. I started a small bakery in my kitchen. ' +
    'Every morning I baked bread for my neighbors. They told their friends about the bread. Today the bakery has twelve employees. ' +
    'We ship cakes all over the country. Thank you for listening to my story.';
  const sentencesOf = (script: string) => script.split(/(?<=\.)\s+/).map((s) => s.replace(/[.,:]/g, '').toLowerCase());

  /** Feeds each sentence as one final result (update, then resetUtterance, as the controller does). */
  function readFinals(a: ScriptAligner, sentences: string[]): number[] {
    return sentences.map((s) => {
      a.update(s);
      a.resetUtterance();
      return a.cursor;
    });
  }

  it('follows the rest of the take after a skipped sentence', () => {
    const a = new ScriptAligner(STORY);
    const s = sentencesOf(STORY);
    // Sentence 3 ("I started a small bakery in my kitchen", 19..26) is skipped. The jump to sentence 4
    // waits for one more result (two-update confirmation); reading on from there confirms it.
    const cursors = readFinals(a, [s[0]!, s[1]!, s[3]!, s[4]!, s[5]!, s[6]!, s[7]!]);
    expect(cursors).toEqual([8, 18, 18, 41, 47, 54, 61]);
    expect(a.isComplete).toBe(true);
  });

  it('follows the rest of the take after a heading that is not read', () => {
    const script = STORY.replace('to do. ', 'to do. Part Two: How The Bakery Grew. ');
    const a = new ScriptAligner(script);
    const s = sentencesOf(script).filter((x) => !x.startsWith('part two'));
    // The heading is words 19..24, so every later sentence sits six words further on.
    const cursors = readFinals(a, s);
    expect(cursors).toEqual([8, 18, 18, 40, 47, 53, 60, 67]);
    expect(a.isComplete).toBe(true);
  });

  it('still does not jump on two unrelated results that happen to match far apart', () => {
    const a = new ScriptAligner(STORY);
    const s = sentencesOf(STORY);
    readFinals(a, [s[0]!]);
    expect(a.cursor).toBe(8);
    // An ad-lib quoting the closing line, then one quoting a line before it: not reading on.
    readFinals(a, ['thank you for listening to my story', 'today the bakery has twelve employees']);
    expect(a.cursor).toBe(8);
  });
});

describe('a refrain repeated in the script after a skipped sentence', () => {
  const REFRAIN =
    'Last year I lost my job and my savings. And that is why we never give up. I started a small bakery in my kitchen. ' +
    'Every morning I baked bread for my neighbors. And that is why we never give up. Today the bakery has twelve employees.';
  const sentences = REFRAIN.split(/(?<=\.)\s+/).map((s) => s.replace(/[.,:]/g, '').toLowerCase().split(' '));
  // Words: refrain 9..16, "kitchen" 24, refrain again 33..40, "employees" 46.

  it('never moves back to the first copy while the second is read word by word', () => {
    const a = new ScriptAligner(REFRAIN);
    for (const words of sentences.slice(0, 3)) {
      speak(a, words);
      a.resetUtterance();
    }
    expect(a.cursor).toBe(24);
    // Sentence 4 is skipped; the refrain is read again.
    const { results } = speak(a, sentences[4]!);
    results.forEach((r) => expect(r.cursor).toBeGreaterThanOrEqual(24));
    a.resetUtterance();
    speak(a, sentences[5]!);
    expect(a.cursor).toBe(46);
  });

  it('never moves back to the first copy in one long utterance', () => {
    const a = new ScriptAligner(REFRAIN);
    const { hyp } = speak(a, sentences.slice(0, 3).flat());
    expect(a.cursor).toBe(24);
    const { results, hyp: after } = speak(a, sentences[4]!, hyp);
    results.forEach((r) => expect(r.cursor).toBeGreaterThanOrEqual(24));
    speak(a, sentences[5]!, after);
    expect(a.cursor).toBe(46);
  });

  it('never moves back to the first copy with final results', () => {
    const a = new ScriptAligner(REFRAIN);
    const cursors = [0, 1, 2, 4, 5].map((i) => {
      a.update(sentences[i]!.join(' '));
      a.resetUtterance();
      return a.cursor;
    });
    expect(cursors.slice(0, 3)).toEqual([8, 16, 24]);
    cursors.slice(3).forEach((c) => expect(c).toBeGreaterThanOrEqual(24));
    expect(cursors[4]).toBe(46);
  });

  it('still follows a speaker who re-reads an earlier line that occurs once', () => {
    const a = new ScriptAligner(REFRAIN);
    const { hyp } = speak(a, sentences.slice(0, 4).flat());
    expect(a.cursor).toBe(32);
    // Back to "I started a small bakery in my kitchen" (17..24).
    const { results } = speak(a, sentences[2]!, hyp);
    expect(results.some((r) => r.kind === 'back')).toBe(true);
    expect(a.cursor).toBe(24);
  });
});
