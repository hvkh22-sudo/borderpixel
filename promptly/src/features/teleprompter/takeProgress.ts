/**
 * Remaining reading time during a take, for the record screen's overlay.
 * The readout is a normal view above the camera preview and never part of the
 * video file (the app does not screen-record). Pure and deterministic.
 *
 *  - Voice Follow: the words after the speaker's position, at their learned pace
 *    (or the default pace until enough takes were measured).
 *  - Timed: the words the prompter has not scrolled past yet, at the current speed.
 *    Position is integrated from the speed while it plays; after a manual drag,
 *    tap or nudge the position is unknown, so no estimate is shown until a restart.
 *  - Manual: no estimate (the creator scrolls; there is no pace to use).
 */
import { countWords, countWordsFrom, type WordIndex } from '../voice-follow/text';

export interface TimedProgress {
  /** Words scrolled past since the top of the script. */
  words: number;
  /** False after a manual jump: the position is no longer known. */
  known: boolean;
}

/** A take that starts with the prompter at the top knows its position; one moved beforehand does not. */
export function startTimedProgress(atTop: boolean): TimedProgress {
  return { words: 0, known: atTop };
}

export function unknownTimedProgress(): TimedProgress {
  return { words: 0, known: false };
}

export function timedProgressAtEnd(totalWords: number): TimedProgress {
  return { words: Math.max(0, totalWords), known: true };
}

/** Adds `dtMs` of scrolling at `wpm` (the Timed prompter moves a constant number of words a minute). */
export function advanceTimedProgress(p: TimedProgress, dtMs: number, wpm: number, totalWords: number): TimedProgress {
  if (!p.known || !Number.isFinite(dtMs) || dtMs <= 0 || !Number.isFinite(wpm) || wpm <= 0) return p;
  return { known: true, words: Math.min(Math.max(0, totalWords), p.words + (dtMs * wpm) / 60_000) };
}

/**
 * Words left after a Voice Follow character offset (the end of the last spoken word).
 * With `index` (buildWordIndex(script), built once per script) no text is re-read: the record
 * screen asks on every render of a take.
 */
export function voiceRemainingWords(script: string, charOffset: number, index?: WordIndex): number {
  if (index && index.text === script) return countWordsFrom(index, charOffset);
  const from = Math.max(0, Math.min(script.length, Number.isFinite(charOffset) ? charOffset : 0));
  return countWords(script.slice(from));
}

/** Whole seconds (rounded up, so words left never read as 0:00), or null without a usable pace. */
export function remainingSeconds(remainingWords: number, wpm: number): number | null {
  if (!Number.isFinite(remainingWords) || !Number.isFinite(wpm) || wpm <= 0) return null;
  return Math.ceil((Math.max(0, remainingWords) / wpm) * 60);
}

export type TakeProgressInput =
  | { mode: 'voice'; script: string; charOffset: number; wpm: number; index?: WordIndex }
  | { mode: 'timed'; totalWords: number; progress: TimedProgress; wpm: number }
  | { mode: 'manual' };

export function remainingTakeSeconds(input: TakeProgressInput): number | null {
  if (input.mode === 'voice') return remainingSeconds(voiceRemainingWords(input.script, input.charOffset, input.index), input.wpm);
  if (input.mode === 'timed') {
    if (!input.progress.known) return null;
    return remainingSeconds(input.totalWords - input.progress.words, input.wpm);
  }
  return null;
}
