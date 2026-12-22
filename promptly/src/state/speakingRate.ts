/**
 * The creator's learned speaking rate (persisted in the KV store under its
 * own key, so resetting display settings does not forget it).
 *
 * Hydrated at start-up. When storage could not be opened then but opens later in the session,
 * `record` reads the saved history first and adds to it, so the in-memory (empty) history never
 * replaces the samples already saved.
 */
import { create } from 'zustand';

import {
  addSample,
  durationWpm,
  EMPTY_RATE_HISTORY,
  estimateWpm,
  parseRateHistory,
  type RateSample,
  type SpeakingRateHistory,
} from '../features/teleprompter/speakingRate';
import { getRepositories } from '../services/db';

export const SPEAKING_RATE_KEY = 'speakingRate.v1';

interface SpeakingRateStore {
  history: SpeakingRateHistory;
  /** `history` includes the saved samples (read at start-up or by a later `record`). */
  hydrated: boolean;
  hydrate(raw: unknown): void;
  /**
   * Adds a sample and persists it (best effort; never throws). Before hydration it reads the saved
   * history first and merges into it; if that read fails nothing is written and the sample waits
   * in memory for the next take.
   */
  record(sample: RateSample): Promise<void>;
  reset(): void;
}

/** Bumped by reset (Delete all): a record that started before it writes nothing afterwards. */
let resets = 0;

export const useSpeakingRate = create<SpeakingRateStore>((set, get) => ({
  history: EMPTY_RATE_HISTORY,
  hydrated: false,
  hydrate: (raw) => set({ history: parseRateHistory(raw), hydrated: true }),
  record: async (sample) => {
    set({ history: addSample(get().history, sample) });
    const generation = resets;
    try {
      const { kv } = await getRepositories();
      if (!get().hydrated) {
        const raw = await kv.get<unknown>(SPEAKING_RATE_KEY, null);
        // Delete all ran during the read: what was read is gone, and so is this take's sample.
        if (resets !== generation) return;
        if (!get().hydrated) {
          // Nothing is written before hydration, so every sample in memory is new to storage.
          const merged = get().history.samples.reduce(addSample, parseRateHistory(raw));
          set({ history: merged, hydrated: true });
        }
      }
      // The latest state, not this call's: a concurrent record may have added a sample meanwhile.
      await kv.set(SPEAKING_RATE_KEY, get().history);
    } catch (e) {
      if (__DEV__) console.warn('speaking rate not saved', e);
    }
  },
  // Not hydrated: the next record reads storage again (empty after Delete all).
  reset: () => {
    resets++;
    set({ history: EMPTY_RATE_HISTORY, hydrated: false });
  },
}));

/** Personal pace in WPM, or null until enough takes were measured. */
export function useLearnedWpm(): number | null {
  return useSpeakingRate((s) => estimateWpm(s.history));
}

/** WPM for duration estimates (personal pace, or the default). */
export function useDurationWpm(): number {
  return useSpeakingRate((s) => durationWpm(s.history));
}
