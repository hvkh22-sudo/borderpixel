import {
  EMPTY_REVIEW_PROMPT,
  parseReviewPrompt,
  recordAsk,
  recordExport,
  REVIEW_MIN_GAP_MS,
  shouldAskForReview,
} from '../reviewPrompt';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

describe('review prompt policy', () => {
  it('waits for the third successful export', () => {
    let s = EMPTY_REVIEW_PROMPT;
    s = recordExport(s);
    s = recordExport(s);
    expect(shouldAskForReview(s, NOW)).toBe(false);
    s = recordExport(s);
    expect(shouldAskForReview(s, NOW)).toBe(true);
  });

  it('asks at most three times, at least 120 days apart', () => {
    let s = { exports: 10, asks: [] as number[] };
    s = recordAsk(s, NOW);
    expect(shouldAskForReview(s, NOW + 119 * DAY)).toBe(false);
    expect(shouldAskForReview(s, NOW + REVIEW_MIN_GAP_MS)).toBe(true);
    s = recordAsk(recordAsk(s, NOW + 120 * DAY), NOW + 240 * DAY);
    expect(shouldAskForReview(s, NOW + 2000 * DAY)).toBe(false);
  });

  it('does not ask again when the clock was set back', () => {
    const s = recordAsk({ exports: 5, asks: [] }, NOW);
    expect(shouldAskForReview(s, NOW - 365 * DAY)).toBe(false);
  });

  it('parses junk into the empty state', () => {
    expect(parseReviewPrompt(null)).toEqual(EMPTY_REVIEW_PROMPT);
    expect(parseReviewPrompt('x')).toEqual(EMPTY_REVIEW_PROMPT);
    expect(parseReviewPrompt({ exports: -3, asks: 'no' })).toEqual(EMPTY_REVIEW_PROMPT);
    expect(parseReviewPrompt({ exports: 4.7, asks: [1, 'a', 2, NaN, 3, 4] })).toEqual({ exports: 4, asks: [2, 3, 4] });
  });
});
