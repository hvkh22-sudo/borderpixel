/** Ephemeral, per-launch app state (not persisted). */
import { create } from 'zustand';

interface SessionStore {
  /**
   * Ids of the takes found on disk at start-up that were never registered (app killed while saving).
   * Ids rather than a count: Home shows only those that still exist, so a recovered take deleted from
   * any screen (take screen, Takes, a future one) leaves the card's count without needing each delete
   * path to report back here.
   */
  recoveredTakeIds: readonly string[];
  setRecoveredTakes(ids: readonly string[]): void;
  dismissRecovered(): void;
  /**
   * Bumped when the editor has written or discarded a script after its screen was left. Lists loaded
   * on focus (Home, Library) include it in their load deps, so a list that loaded while that write was
   * still on its way to storage reloads once it lands (B100: Back focuses the list before the discard
   * of an untouched empty script reaches storage).
   */
  scriptsVersion: number;
  scriptsChanged(): void;
}

export const useSession = create<SessionStore>((set) => ({
  recoveredTakeIds: [],
  setRecoveredTakes: (ids) => set({ recoveredTakeIds: [...ids] }),
  dismissRecovered: () => set({ recoveredTakeIds: [] }),
  scriptsVersion: 0,
  scriptsChanged: () => set((st) => ({ scriptsVersion: st.scriptsVersion + 1 })),
}));
