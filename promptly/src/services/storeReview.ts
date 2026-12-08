/**
 * Asks the OS for its rating dialog after a successful export, within the limits in
 * src/features/monetization/reviewPrompt.ts. Best effort: never throws, never blocks the export.
 */
import * as StoreReview from 'expo-store-review';

import {
  parseReviewPrompt,
  recordAsk,
  recordExport,
  REVIEW_PROMPT_KEY,
  shouldAskForReview,
} from '../features/monetization/reviewPrompt';
import { track } from './analytics';
import { getRepositories } from './db';
import { logDiagnostic } from './diagnosticsLog';

export async function noteExportForReview(now: number = Date.now()): Promise<void> {
  try {
    const { kv } = await getRepositories();
    let state = recordExport(parseReviewPrompt(await kv.get<unknown>(REVIEW_PROMPT_KEY, null)));
    if (shouldAskForReview(state, now) && (await StoreReview.isAvailableAsync())) {
      // Count the ask before showing it, so a crash inside the dialog never makes us ask again soon.
      state = recordAsk(state, now);
      await kv.set(REVIEW_PROMPT_KEY, state);
      track({ name: 'review_prompt_requested' });
      await StoreReview.requestReview();
      return;
    }
    await kv.set(REVIEW_PROMPT_KEY, state);
  } catch (e) {
    logDiagnostic('export', 'review_prompt_failed', e);
  }
}
