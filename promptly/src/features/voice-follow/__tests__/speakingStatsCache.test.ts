/* estimateSpeakingSeconds tokenizes an unchanged text once, keeps memory bounded, and gives the same estimate. */
import { countPauses } from '../../teleprompter/marks';
import {
  countWords,
  estimateSpeakingSeconds,
  SPEAKING_STATS_CACHE_SIZE,
  speakingSecondsFromWords,
  speakingStatsFor,
} from '../text';

// jest.mock is hoisted above the imports, so text.ts sees the counting countPauses.
jest.mock('../../teleprompter/marks', () => {
  const actual = jest.requireActual('../../teleprompter/marks');
  return { ...actual, countPauses: jest.fn(actual.countPauses) };
});

const reads = countPauses as unknown as jest.Mock;
const readsOf = (text: string) => reads.mock.calls.filter((c) => c[0] === text).length;
const { countPauses: realCountPauses } = jest.requireActual('../../teleprompter/marks');

it('gives the same estimate as counting from scratch, and reads an unchanged text once', () => {
  const text = 'Stats cache: hello there, creators. // Today we film a short intro. 今日は良い天気です。';
  const expected = speakingSecondsFromWords(countWords(text), realCountPauses(text), 150);
  expect(estimateSpeakingSeconds(text, 150)).toBe(expected);
  expect(estimateSpeakingSeconds(text, 180)).toBe(speakingSecondsFromWords(countWords(text), realCountPauses(text), 180));
  expect(speakingStatsFor(text)).toEqual({ words: countWords(text), pauses: realCountPauses(text) });
  expect(readsOf(text)).toBe(1);
  expect(estimateSpeakingSeconds('', 150)).toBe(0);
  expect(estimateSpeakingSeconds('   // ', 150)).toBe(0);
});

it('recomputes a changed text and evicts the oldest past the cap', () => {
  const first = 'Stats cache eviction: the first script body';
  estimateSpeakingSeconds(first);
  const edited = `${first} with one more line`;
  estimateSpeakingSeconds(edited);
  expect(readsOf(edited)).toBe(1);
  for (let i = 0; i < SPEAKING_STATS_CACHE_SIZE; i++) estimateSpeakingSeconds(`filler script number ${i}`);
  estimateSpeakingSeconds(first);
  expect(readsOf(first)).toBe(2);
});
