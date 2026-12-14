/**
 * Voice Follow benchmark (item 20 of the 2026-12-08 plan). Simulates a speaker reading a script and
 * a streaming recognizer, feeds the hypotheses to the real ScriptAligner the way
 * voiceFollowController does (partial hypotheses grow word by word, a final result resets the
 * utterance), and measures how closely the cursor follows the speaker.
 *
 * This is a simulation: the error models are simple and seeded, not recordings of real speech.
 * It measures the aligner's behaviour on known kinds of trouble; it says nothing about a real
 * recognizer's accuracy, which only a device test can show.
 *
 * Test-only: nothing in the app imports this folder.
 */
import { ScriptAligner, type AlignerConfig } from '../aligner';
import { tokenize } from '../text';
import { ADLIBS, BENCH_LANGUAGES, CONFUSIONS, FILLERS, NUMBER_WORDS, SENTENCES, type BenchLanguage } from './corpus';

export type Condition = 'clean' | 'asrErrors' | 'spelling' | 'adLibs' | 'riffs' | 'repeats' | 'restarts' | 'skips' | 'pauses' | 'numbers' | 'combined';
export const CONDITIONS: Condition[] = ['clean', 'asrErrors', 'spelling', 'adLibs', 'riffs', 'repeats', 'restarts', 'skips', 'pauses', 'numbers', 'combined'];

/**
 * - clean: every word heard as written.
 * - asrErrors: 12% of words misheard (known confusions or one letter off), 8% missed, fillers.
 * - spelling: Hebrew full/defective spelling (an added or dropped ו/י); Arabic final ة/ه and ى/ي and a
 *   dropped or added long vowel; German ß/ss and ä/ae; Spanish, Portuguese and French accents left off;
 *   English US/UK (-or/-our, -ize/-ise, English only); otherwise a one-letter variant.
 * - adLibs: a short unrelated phrase after a third of the sentences.
 * - riffs: off-script talk made of words from later in the script, in a scrambled order (the hard
 *   case for false forward jumps).
 * - repeats: a stumble: the last 3-6 words said again (the prompter should stay put).
 * - restarts: back to the start of the previous sentence and read on (the prompter should follow back).
 * - skips: a whole sentence left out (the prompter should catch up).
 * - pauses: utterances end more often (the recognizer restarts).
 * - numbers: digits in the script said as words, written by the recognizer as words or digits.
 * - combined: all of the above at milder rates.
 */

/** Within this many words of the speaker counts as "on the right line" (about 6 words a line). */
export const ON_LINE_WORDS = 3;
/** Further ahead than this is a false forward jump (REQ-VT-2: no jump of more than one line). */
export const AHEAD_JUMP_WORDS = 6;

/** The letter a near-miss ends in (one letter off) when no known confusion applies. */
const NEAR_MISS_LETTER: Record<BenchLanguage, string> = { en: 'e', he: 'ה', es: 'e', pt: 'e', fr: 'e', de: 'e', ar: 'ه' };

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)]!;

/** A script of 6-10 sentences from the bank, numbers included or not. */
export function makeScript(lang: BenchLanguage, seed: number): string {
  const r = rng(seed);
  const pool = [...SENTENCES[lang]];
  const n = 6 + Math.floor(r() * 5);
  const out: string[] = [];
  for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]!);
  return out.join(' ');
}

interface Spoken {
  /** What the recognizer writes for this spoken word. */
  heard: string[];
  /** Script word index the speaker is at after saying it (unchanged for ad-libs). */
  truth: number;
  /** The recognizer finishes the utterance after this word (pause or engine restart). */
  endUtterance?: boolean;
  /** The speaker went back to an earlier sentence with this word (a restart). */
  movedBack?: boolean;
}

const stripAccents = (w: string) => w.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
const ARABIC_FINAL_SWAP: Record<string, string> = { ة: 'ه', ه: 'ة', ى: 'ي', ي: 'ى' };
const GERMAN_SPELLING: [RegExp, string][] = [
  [/ß/, 'ss'],
  [/ä/, 'ae'],
  [/ö/, 'oe'],
  [/ü/, 'ue'],
];

/** A spelling variant a recognizer may write (see the `spelling` condition above). */
function respell(word: string, lang: BenchLanguage, r: () => number): string {
  if (lang === 'ar') {
    const last = word[word.length - 1]!;
    if (ARABIC_FINAL_SWAP[last] && r() < 0.6) return word.slice(0, -1) + ARABIC_FINAL_SWAP[last];
    const at = 1 + Math.floor(r() * (word.length - 2));
    const ch = word[at];
    // A long vowel (ا و ي) dropped, or one added, as in colloquial or careless spelling.
    if (ch === 'ا' || ch === 'و' || ch === 'ي') return word.slice(0, at) + word.slice(at + 1);
    return word.slice(0, at) + pick(r, ['ا', 'و', 'ي']) + word.slice(at);
  }
  if (lang === 'de') {
    const lower = word.toLowerCase();
    const rule = GERMAN_SPELLING.find(([re]) => re.test(lower));
    if (rule && r() < 0.7) return lower.replace(rule[0], rule[1]);
  }
  if ((lang === 'es' || lang === 'pt' || lang === 'fr') && stripAccents(word) !== word && r() < 0.5) {
    return stripAccents(word.toLowerCase());
  }
  if (lang === 'he') {
    const at = 1 + Math.floor(r() * (word.length - 2));
    const ch = word[at];
    // Defective spelling drops a ו or י; full spelling adds one.
    if (ch === 'ו' || ch === 'י') return word.slice(0, at) + word.slice(at + 1);
    return word.slice(0, at) + (r() < 0.5 ? 'ו' : 'י') + word.slice(at);
  }
  const lower = word.toLowerCase();
  if (lang === 'en' && lower.endsWith('or')) return `${lower.slice(0, -2)}our`;
  if (lang === 'en' && lower.endsWith('ize')) return `${lower.slice(0, -3)}ise`;
  const at = 1 + Math.floor(r() * (lower.length - 2));
  return lower.slice(0, at) + lower.slice(at + 1);
}

/** Turns the script into what the recognizer hears, under one condition. */
export function simulate(script: string, lang: BenchLanguage, condition: Condition, seed: number): Spoken[] {
  const r = rng(seed * 7919 + CONDITIONS.indexOf(condition));
  const toks = tokenize(script);
  const words = toks.map((t) => script.slice(t.start, t.end));
  // Tokens carry no punctuation: a sentence ends where the text right after the word has . ! or ?
  const endsSentence = toks.map((t) => /^[^\p{L}\p{N}]*[.!?]/u.test(script.slice(t.end, t.end + 3)));
  const all = condition === 'combined';
  const asr = all || condition === 'asrErrors';
  const adlibs = all || condition === 'adLibs';
  const repeats = all || condition === 'repeats';
  const pauses = all || condition === 'pauses';
  const numbers = all || condition === 'numbers';
  // Rates: 'combined' uses milder rates so it stays a realistic, not hostile, take.
  const subRate = all ? 0.06 : 0.12;
  const dropRate = all ? 0.04 : 0.08;
  const fillerRate = all ? 0.03 : 0.06;

  const riffs = all || condition === 'riffs';
  const restarts = all || condition === 'restarts';
  const skips = all || condition === 'skips';
  const spelling = all || condition === 'spelling';
  const sentenceStarts = [0];
  endsSentence.forEach((end, i) => end && i + 1 < words.length && sentenceStarts.push(i + 1));

  const out: Spoken[] = [];
  let truth = -1;
  let sinceUtterance = 0;
  let utteranceLen = 10 + Math.floor(r() * 15);
  const push = (s: Spoken) => {
    sinceUtterance++;
    if (sinceUtterance >= utteranceLen || (pauses && r() < 0.08)) {
      s.endUtterance = true;
      sinceUtterance = 0;
      utteranceLen = 10 + Math.floor(r() * 15);
    }
    out.push(s);
  };

  let skipped = false;
  let restartCount = 0;
  for (let i = 0; i < words.length; i++) {
    // Leave out one whole sentence (not the first or last) per script.
    if (skips && !skipped && i > 0 && sentenceStarts.includes(i) && i < words.length - 20 && r() < 0.3) {
      const next = sentenceStarts.find((x) => x > i);
      if (next !== undefined) {
        skipped = true;
        i = next;
      }
    }
    const w = words[i]!;
    truth = i;
    // A recognizer that misses a word entirely.
    if (asr && r() < dropRate) {
      out.push({ heard: [], truth });
      continue;
    }
    let heard = [w];
    const bare = w.replace(/^[\p{P}]+|[\p{P}]+$/gu, '');
    if (numbers && /^\p{N}+$/u.test(bare.replace(/^ב-?/, '')) && NUMBER_WORDS[lang][bare.replace(/^ב-?/, '')]) {
      // Said as words; written by the recognizer as words or digits, half and half.
      const spokenNumber = NUMBER_WORDS[lang][bare.replace(/^ב-?/, '')]!;
      heard = r() < 0.5 ? spokenNumber.split(' ') : [bare];
    } else if (spelling && r() < (all ? 0.08 : 0.2) && bare.length > 3) {
      heard = [respell(bare, lang, r)];
    } else if (asr && r() < subRate) {
      const lower = bare.toLowerCase();
      const confused = CONFUSIONS[lang][lower];
      // A known confusion, else a near-miss spelling (one letter off), as recognizers produce.
      heard = [confused ?? (lower.length > 3 ? lower.slice(0, -1) + NEAR_MISS_LETTER[lang] : lower)];
    }
    push({ heard, truth });
    if (asr && r() < fillerRate) push({ heard: pick(r, FILLERS[lang]).split(' '), truth });
    // Ad-lib between sentences.
    if (adlibs && endsSentence[i] && r() < 0.35) {
      for (const a of pick(r, ADLIBS[lang]).split(' ')) push({ heard: [a], truth });
    }
    // Re-read the last few words (stumble and repeat), now and then. The prompter should stay
    // where it is, so the scoring position stays at the furthest word.
    if (repeats && i > 8 && r() < 0.05) {
      const back = 3 + Math.floor(r() * 4);
      for (let j = i - back + 1; j <= i; j++) push({ heard: [words[j]!], truth: i });
    }
    // Off-script riff using words from later in the script, scrambled.
    if (riffs && endsSentence[i] && i + 12 < words.length && r() < 0.3) {
      const later = words.slice(i + 1, Math.min(words.length, i + 60));
      const n = 4 + Math.floor(r() * 5);
      for (let k = 0; k < n; k++) push({ heard: [pick(r, later)], truth: i });
    }
    // Go back to the start of the previous sentence and read on from there.
    if (restarts && endsSentence[i] && r() < 0.2) {
      const prev = [...sentenceStarts].reverse().find((x) => x <= i - 6);
      if (prev !== undefined && i - prev >= 8) {
        restartCount++;
        if (restartCount <= 2) {
          // Re-read the whole previous sentence; the prompter should come back with the speaker.
          for (let j = prev; j <= i; j++) push({ heard: [words[j]!], truth: j, movedBack: true });
        }
      }
    }
  }
  return out;
}

export interface RunMetrics {
  steps: number;
  onLine: number;
  /** Steps where the cursor was more than AHEAD_JUMP_WORDS ahead of the speaker. */
  aheadSteps: number;
  /** Times the cursor went from on the line to more than a line ahead (false forward jumps). */
  falseJumps: number;
  /** Length in words of each stretch off the line (how long recovery took). */
  offStreaks: number[];
  lags: number[];
  completed: boolean;
}

/** Feeds the simulated hypotheses to the real aligner the way the controller does. */
export function runOne(script: string, spoken: Spoken[], config?: Partial<AlignerConfig>): RunMetrics {
  const aligner = new ScriptAligner(script, config);
  const m: RunMetrics = { steps: 0, onLine: 0, aheadSteps: 0, falseJumps: 0, offStreaks: [], lags: [], completed: false };
  let wasAhead = false;
  let streak = 0;
  let hyp: string[] = [];
  for (const s of spoken) {
    if (s.heard.length) {
      hyp.push(...s.heard);
      aligner.update(hyp.join(' '));
    }
    const err = aligner.cursor - s.truth;
    m.steps++;
    if (Math.abs(err) <= ON_LINE_WORDS) {
      m.onLine++;
      if (streak) m.offStreaks.push(streak);
      streak = 0;
    } else streak++;
    const ahead = err > AHEAD_JUMP_WORDS;
    if (ahead) m.aheadSteps++;
    // A jump ahead while the speaker did not move back (a restart is scored separately).
    if (ahead && !wasAhead && !s.movedBack) m.falseJumps++;
    wasAhead = ahead;
    m.lags.push(Math.max(0, -err));
    if (s.endUtterance) {
      aligner.resetUtterance();
      hyp = [];
    }
  }
  if (streak) m.offStreaks.push(streak);
  m.completed = aligner.cursor >= aligner.wordCount - 3;
  return m;
}

export interface Summary {
  lang: BenchLanguage;
  condition: Condition;
  scripts: number;
  /** Share of steps on the speaker's line, 0..1. */
  onLine: number;
  /** False forward jumps per 1,000 spoken words. */
  falseJumpsPer1k: number;
  /** 90th percentile of the off-line stretches, in words (how long the prompter takes to come back). */
  recoveryP90: number;
  /** Share of steps more than a line ahead, 0..1. */
  ahead: number;
  /** Share of scripts followed to the end. */
  completed: number;
}

const p90 = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]!;
};

/** 25 scripts per language, every condition, in every bench language unless `languages` says otherwise. */
export function runBenchmark(
  config?: Partial<AlignerConfig>,
  scriptsPerLanguage = 25,
  languages: BenchLanguage[] = BENCH_LANGUAGES,
): Summary[] {
  const out: Summary[] = [];
  for (const lang of languages) {
    for (const condition of CONDITIONS) {
      let steps = 0;
      let onLine = 0;
      let ahead = 0;
      let completed = 0;
      let falseJumps = 0;
      const streaks: number[] = [];
      for (let k = 0; k < scriptsPerLanguage; k++) {
        const seed = 1000 + k;
        const script = makeScript(lang, seed);
        const m = runOne(script, simulate(script, lang, condition, seed), config);
        steps += m.steps;
        onLine += m.onLine;
        ahead += m.aheadSteps;
        if (m.completed) completed++;
        falseJumps += m.falseJumps;
        streaks.push(...m.offStreaks);
      }
      out.push({
        lang,
        condition,
        scripts: scriptsPerLanguage,
        onLine: onLine / steps,
        falseJumpsPer1k: (falseJumps / steps) * 1000,
        recoveryP90: p90(streaks),
        ahead: ahead / steps,
        completed: completed / scriptsPerLanguage,
      });
    }
  }
  return out;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function formatSummary(rows: Summary[]): string {
  const lines = [
    '| Language | Condition | On the right line | False jumps ahead / 1,000 words | Back on the line within (words, p90) | Time more than a line ahead | Followed to the end |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of rows)
    lines.push(`| ${r.lang} | ${r.condition} | ${pct(r.onLine)} | ${r.falseJumpsPer1k.toFixed(1)} | ${r.recoveryP90} | ${pct(r.ahead)} | ${pct(r.completed)} |`);
  return lines.join('\n');
}
