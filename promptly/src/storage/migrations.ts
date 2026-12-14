import type { SqlExecutor } from './sql';

/**
 * Ordered schema migrations. Never edit a shipped migration; append a new one.
 * Large media lives on the file system; the DB stores file names only.
 */
export const MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS scripts (
     id TEXT PRIMARY KEY NOT NULL,
     title TEXT NOT NULL,
     body TEXT NOT NULL,
     favorite INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     last_opened_at INTEGER,
     deleted_at INTEGER
   );
   CREATE INDEX IF NOT EXISTS idx_scripts_updated ON scripts(updated_at DESC);
   CREATE TABLE IF NOT EXISTS script_versions (
     id TEXT PRIMARY KEY NOT NULL,
     script_id TEXT NOT NULL,
     body TEXT NOT NULL,
     source TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS idx_versions_script ON script_versions(script_id, created_at DESC);
   CREATE TABLE IF NOT EXISTS recordings (
     id TEXT PRIMARY KEY NOT NULL,
     script_id TEXT,
     file_name TEXT NOT NULL,
     duration_ms INTEGER NOT NULL DEFAULT 0,
     width INTEGER,
     height INTEGER,
     created_at INTEGER NOT NULL,
     captions_json TEXT,
     caption_style TEXT,
     saved_to_library INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'ready'
   );
   CREATE INDEX IF NOT EXISTS idx_recordings_created ON recordings(created_at DESC);
   CREATE TABLE IF NOT EXISTS kv (
     key TEXT PRIMARY KEY NOT NULL,
     value TEXT NOT NULL
   );`,
  `ALTER TABLE recordings ADD COLUMN caption_position TEXT NOT NULL DEFAULT 'lower';`,
  // Script organization: one optional folder per script. NULL folder_id = "No folder".
  `CREATE TABLE IF NOT EXISTS folders (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     sort_order INTEGER NOT NULL DEFAULT 0
   );
   ALTER TABLE scripts ADD COLUMN folder_id TEXT;
   CREATE INDEX IF NOT EXISTS idx_scripts_folder ON scripts(folder_id);`,
  // Separately captured audio (Voice Follow) could not be merged: the take is video only.
  `ALTER TABLE recordings ADD COLUMN audio_missing INTEGER NOT NULL DEFAULT 0;`,
  // Take review: one "best take" per script and a short private note per take.
  `ALTER TABLE recordings ADD COLUMN is_best INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE recordings ADD COLUMN note TEXT;`,
  // One row per recording file. A race between orphan recovery and a take's own save could
  // register a file twice. Keep the earliest row (the one getByFileName, and so the take screen,
  // resolved), fill in what only a duplicate knew (script, length, size, captions, note, marks),
  // drop the duplicate rows (never a file), then let the database refuse a second row.
  `UPDATE recordings SET
     script_id = COALESCE(script_id, (SELECT d.script_id FROM recordings d WHERE d.file_name = recordings.file_name AND d.script_id IS NOT NULL ORDER BY d.rowid LIMIT 1)),
     duration_ms = (SELECT MAX(d.duration_ms) FROM recordings d WHERE d.file_name = recordings.file_name),
     width = COALESCE(width, (SELECT d.width FROM recordings d WHERE d.file_name = recordings.file_name AND d.width IS NOT NULL ORDER BY d.rowid LIMIT 1)),
     height = COALESCE(height, (SELECT d.height FROM recordings d WHERE d.file_name = recordings.file_name AND d.height IS NOT NULL ORDER BY d.rowid LIMIT 1)),
     captions_json = CASE WHEN captions_json IS NOT NULL AND captions_json NOT IN ('', '[]') THEN captions_json
       ELSE COALESCE((SELECT d.captions_json FROM recordings d WHERE d.file_name = recordings.file_name AND d.captions_json IS NOT NULL AND d.captions_json NOT IN ('', '[]') ORDER BY d.rowid LIMIT 1), captions_json) END,
     caption_style = CASE WHEN captions_json IS NOT NULL AND captions_json NOT IN ('', '[]') THEN caption_style
       WHEN EXISTS (SELECT 1 FROM recordings d WHERE d.file_name = recordings.file_name AND d.captions_json IS NOT NULL AND d.captions_json NOT IN ('', '[]'))
         THEN (SELECT d.caption_style FROM recordings d WHERE d.file_name = recordings.file_name AND d.captions_json IS NOT NULL AND d.captions_json NOT IN ('', '[]') ORDER BY d.rowid LIMIT 1)
       ELSE caption_style END,
     caption_position = CASE WHEN captions_json IS NOT NULL AND captions_json NOT IN ('', '[]') THEN caption_position
       WHEN EXISTS (SELECT 1 FROM recordings d WHERE d.file_name = recordings.file_name AND d.captions_json IS NOT NULL AND d.captions_json NOT IN ('', '[]'))
         THEN (SELECT d.caption_position FROM recordings d WHERE d.file_name = recordings.file_name AND d.captions_json IS NOT NULL AND d.captions_json NOT IN ('', '[]') ORDER BY d.rowid LIMIT 1)
       ELSE caption_position END,
     note = COALESCE(note, (SELECT d.note FROM recordings d WHERE d.file_name = recordings.file_name AND d.note IS NOT NULL ORDER BY d.rowid LIMIT 1)),
     saved_to_library = (SELECT MAX(d.saved_to_library) FROM recordings d WHERE d.file_name = recordings.file_name),
     is_best = (SELECT MAX(d.is_best) FROM recordings d WHERE d.file_name = recordings.file_name),
     audio_missing = (SELECT MAX(d.audio_missing) FROM recordings d WHERE d.file_name = recordings.file_name),
     status = CASE WHEN EXISTS (SELECT 1 FROM recordings d WHERE d.file_name = recordings.file_name AND d.status = 'ready') THEN 'ready' ELSE status END
   WHERE rowid IN (SELECT MIN(rowid) FROM recordings GROUP BY file_name HAVING COUNT(*) > 1);
   DELETE FROM recordings WHERE rowid NOT IN (SELECT MIN(rowid) FROM recordings GROUP BY file_name);
   CREATE UNIQUE INDEX IF NOT EXISTS idx_recordings_file_name ON recordings(file_name);`,
];

export async function migrate(db: SqlExecutor): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    await db.execAsync('BEGIN');
    try {
      await db.execAsync(MIGRATIONS[version]!);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
      await db.execAsync('COMMIT');
    } catch (e) {
      await db.execAsync('ROLLBACK');
      throw e;
    }
    version++;
  }
  return version;
}
