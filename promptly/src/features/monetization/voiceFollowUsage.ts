/**
 * F6: a free Voice Follow take is used when the take is saved, not when Voice Follow starts.
 * Starting Voice Follow only marks the take (keyed by its file); saving it turns the mark into one
 * used take. The mark is stored, so a take that is saved later (orphan recovery after the app closed
 * or a failed save) still counts, and removing it before counting makes each take count at most once.
 * A crash between the two writes loses that one count, in the user's favour. Both keys are usage
 * counters: they survive "Delete all my data".
 */
import { track } from '../../services/analytics';
import { KeyValueStore, type RecordingRepository, USAGE_KEY_PREFIX } from '../../storage/repositories';
import { isUnreadableRecovered } from '../recording/unreadableTake';
import { LIMITS } from './entitlements';

export const USAGE_VF_KEY = `${USAGE_KEY_PREFIX}voiceFollowSessions`;
const PENDING_PREFIX = `${USAGE_KEY_PREFIX}voiceFollowPending.`;

/** The take a recording file belongs to: `take_X.mp4` and its merged `take_X_av.mp4` are `take_X`. */
export function takeKey(pathOrName: string): string {
  const name = pathOrName.slice(pathOrName.lastIndexOf('/') + 1);
  return name.replace(/\.[^.]+$/, '').replace(/_av$/, '');
}

export function markVoiceFollowTake(kv: KeyValueStore, key: string): Promise<void> {
  return kv.set(PENDING_PREFIX + key, true);
}

export function unmarkVoiceFollowTake(kv: KeyValueStore, key: string): Promise<void> {
  return kv.remove(PENDING_PREFIX + key);
}

/** Counts a marked take. Returns the takes used so far, or null when this take had no mark. */
export async function countVoiceFollowTake(kv: KeyValueStore, key: string): Promise<number | null> {
  if (!(await kv.removeIfPresent(PENDING_PREFIX + key))) return null;
  const used = await kv.increment(USAGE_VF_KEY);
  track({ name: 'voice_follow_trial_used', remaining: Math.max(0, LIMITS.freeVoiceFollowSessions - used) });
  return used;
}

/**
 * At launch, after orphan recovery: counts the marked takes that are saved by now. A recovered take
 * whose file cannot be read was not saved in any useful sense and is not counted. A mark with no
 * saved take is kept (the take may be recovered later). Returns the new count, or null if unchanged.
 */
export async function countSavedVoiceFollowTakes(repos: { kv: KeyValueStore; recordings: RecordingRepository }): Promise<number | null> {
  const marks = await repos.kv.keys(PENDING_PREFIX);
  if (marks.length === 0) return null;
  const files = [...(await repos.recordings.knownFileNames())];
  let used: number | null = null;
  for (const mark of marks) {
    const key = mark.slice(PENDING_PREFIX.length);
    const rows = [];
    for (const file of files.filter((f) => takeKey(f) === key)) {
      const row = await repos.recordings.getByFileName(file);
      if (row) rows.push(row);
    }
    if (rows.length === 0) continue;
    if (rows.every(isUnreadableRecovered)) await unmarkVoiceFollowTake(repos.kv, key);
    else used = (await countVoiceFollowTake(repos.kv, key)) ?? used;
  }
  return used;
}
