/** Ephemeral, per-launch app state (not persisted). */
import { create } from 'zustand';

interface SessionStore {
  /** Takes found on disk at start-up that were never registered (app killed while saving). */
  recoveredTakes: number;
  setRecoveredTakes(n: number): void;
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
  recoveredTakes: 0,
  setRecoveredTakes: (n) => set({ recoveredTakes: n }),
  dismissRecovered: () => set({ recoveredTakes: 0 }),
  scriptsVersion: 0,
  scriptsChanged: () => set((st) => ({ scriptsVersion: st.scriptsVersion + 1 })),
}));
