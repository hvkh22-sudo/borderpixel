import type { Recording } from '../../storage/repositories';

/**
 * A take registered by orphan recovery whose file could not be read (cut off mid-write, corrupt):
 * recovery stores it with no length and no size so the user decides what to do with it. Such a
 * take has no meaningful length (it would show "0:00") and is treated as unplayable until the
 * player loads it after all (Take screen). Pure: works on full rows and list summaries alike.
 */
export function isUnreadableRecovered(rec: Pick<Recording, 'status' | 'durationMs' | 'width' | 'height'>): boolean {
  return rec.status === 'recovered' && rec.durationMs <= 0 && rec.width == null && rec.height == null;
}
