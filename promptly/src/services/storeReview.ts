/**
 * Asks the OS for its rating dialog after a verified export (a video saved to Photos), within the
 * limits in src/features/monetization/reviewPrompt.ts. Share sheet completions are not counted:
 * expo-sharing resolves even when the sheet is closed without sharing. The export is always
 * counted, but the ask happens only while the app is in the foreground: in the background the
 * dialog cannot appear, so asking there would use up one of the lifetime asks for nothing; a
 * later foreground export asks instead. Best effort: never throws, never blocks the export.
 */
import * as StoreReview from 'expo-store-review';
import { AppState } from 'react-native';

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
    if (
      shouldAskForReview(state, now) &&
      AppState.currentState === 'active' &&
      (await StoreReview.isAvailableAsync()) &&
      // Checked again: the app can leave the foreground while the store availability is read.
      AppState.currentState === 'active'
    ) {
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
