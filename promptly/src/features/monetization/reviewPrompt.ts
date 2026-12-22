/**
 * When to ask for a store rating. Asked only right after a verified export (a video saved to
 * Photos; a share sheet can be closed without sharing and still report success), never before the
 * third verified export, only while the app is in the foreground (src/services/storeReview.ts),
 * at most three times in total and at least 120 days apart. The OS decides whether the dialog
 * actually appears (iOS shows it at most three times a year), so this only limits how often we
 * ask; the result is never shown or tracked as a rating.
 */
export const REVIEW_PROMPT_KEY = 'reviewPrompt.v1';
export const REVIEW_MIN_EXPORTS = 3;
export const REVIEW_MAX_ASKS = 3;
export const REVIEW_MIN_GAP_MS = 120 * 24 * 60 * 60 * 1000;

export interface ReviewPromptState {
  /** Verified exports (saves to Photos) counted since this feature shipped. */
  exports: number;
  /** Epoch ms of each time we asked the OS to show the dialog. */
  asks: number[];
}

export const EMPTY_REVIEW_PROMPT: ReviewPromptState = { exports: 0, asks: [] };

/** Parses the stored value; anything unexpected becomes the empty state (never throws). */
export function parseReviewPrompt(raw: unknown): ReviewPromptState {
  if (!raw || typeof raw !== 'object') return EMPTY_REVIEW_PROMPT;
  const r = raw as Record<string, unknown>;
  const exports = typeof r.exports === 'number' && Number.isFinite(r.exports) && r.exports > 0 ? Math.floor(r.exports) : 0;
  const asks = Array.isArray(r.asks)
    ? r.asks.filter((a): a is number => typeof a === 'number' && Number.isFinite(a)).slice(-REVIEW_MAX_ASKS)
    : [];
  return { exports, asks };
}

export function recordExport(state: ReviewPromptState): ReviewPromptState {
  return { ...state, exports: state.exports + 1 };
}

export function shouldAskForReview(state: ReviewPromptState, now: number): boolean {
  if (state.exports < REVIEW_MIN_EXPORTS) return false;
  if (state.asks.length >= REVIEW_MAX_ASKS) return false;
  const last = state.asks.at(-1);
  // A clock set back (last ask "in the future") gives a negative gap, so it waits too.
  return last === undefined || now - last >= REVIEW_MIN_GAP_MS;
}

export function recordAsk(state: ReviewPromptState, now: number): ReviewPromptState {
  return { ...state, asks: [...state.asks, now].slice(-REVIEW_MAX_ASKS) };
}
