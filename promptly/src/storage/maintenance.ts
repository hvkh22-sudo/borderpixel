import type { SqlExecutor } from './sql';

/**
 * Run on every connection to promptly.db when it is opened. `secure_delete` makes SQLite overwrite
 * deleted content with zeros, so deleted script text, captions and take notes do not stay readable
 * in freed pages of the database file (or in the WAL frames written after the delete).
 */
export const CONNECTION_PRAGMAS = 'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;';

/**
 * Removes what deleted rows leave on disk, after "Delete all my data": checkpoints the WAL and
 * truncates it (old frames can still hold the deleted text), rebuilds the file with VACUUM (also
 * clears text deleted by versions without `secure_delete`), then checkpoints again so the rebuilt
 * pages replace the old ones in the main file and the WAL is emptied.
 *
 * Must run on a connection that is not inside a transaction: VACUUM fails inside one.
 */
export async function compactDatabase(exec: SqlExecutor): Promise<void> {
  await exec.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
  await exec.execAsync('VACUUM');
  await exec.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
}
