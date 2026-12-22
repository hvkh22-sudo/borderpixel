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
  /**
   * Bumped when a take's note was stored, a take was saved or a take was deleted. The Takes list
   * includes it in its load deps, so a list that loaded while the note saved on leaving the Take
   * screen was still on its way to storage reloads once it lands (Back focuses the list before that
   * save completes). Home reloads on it even while covered, so its checklist and recent takes are
   * current on the first frame back.
   */
  takesVersion: number;
  takesChanged(): void;
  /**
   * Set by Settings > Privacy > Delete all right before it returns to Home. Expo Router asks every
   * route that dismissTo removes, so an editor lower in the stack with unsaved changes (captions,
   * script, take note) would otherwise hold the way back and offer to save into a row that was just
   * deleted. Every leave guard (usePreventRemove) checks this first and lets its screen go without
   * asking. Home clears it once it is focused again, so later edits are guarded as before.
   */
  dataWiped: boolean;
  markDataWiped(): void;
  clearDataWiped(): void;
  /**
   * True while Settings > Privacy imports a backup. Held here, not in the screen: the import keeps
   * running after Privacy is left, and a Privacy opened again meanwhile must still show Delete all as
   * busy and refuse it (the import's write transaction would make it fail part way).
   */
  backupImporting: boolean;
  setBackupImporting(v: boolean): void;
  /**
   * Ids of blank scripts the Library + button starred because it was showing Favorites. The editor
   * takes the id on its first load, so that star does not keep an untouched script from being
   * discarded (B100) the way a star the user set does. Per launch: after a kill the star counts as
   * the user's and the script is kept.
   */
  starredAtCreation: readonly string[];
  markStarredAtCreation(id: string): void;
  /** True once for an id marked by `markStarredAtCreation`, which it then forgets. */
  takeStarredAtCreation(id: string): boolean;
}

export const useSession = create<SessionStore>((set, get) => ({
  recoveredTakeIds: [],
  setRecoveredTakes: (ids) => set({ recoveredTakeIds: [...ids] }),
  dismissRecovered: () => set({ recoveredTakeIds: [] }),
  scriptsVersion: 0,
  scriptsChanged: () => set((st) => ({ scriptsVersion: st.scriptsVersion + 1 })),
  takesVersion: 0,
  takesChanged: () => set((st) => ({ takesVersion: st.takesVersion + 1 })),
  dataWiped: false,
  markDataWiped: () => set({ dataWiped: true }),
  clearDataWiped: () => set({ dataWiped: false }),
  backupImporting: false,
  setBackupImporting: (v) => set({ backupImporting: v }),
  starredAtCreation: [],
  markStarredAtCreation: (id) => set((st) => ({ starredAtCreation: [...st.starredAtCreation, id] })),
  takeStarredAtCreation: (id) => {
    if (!get().starredAtCreation.includes(id)) return false;
    set((st) => ({ starredAtCreation: st.starredAtCreation.filter((x) => x !== id) }));
    return true;
  },
}));

/** True while Delete all is returning to Home: leave guards let their screens go without asking. */
export const leaveGuardsOff = (): boolean => useSession.getState().dataWiped;
