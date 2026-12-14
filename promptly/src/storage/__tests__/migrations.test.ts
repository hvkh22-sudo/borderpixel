/**
 * @jest-environment node
 */
/* migrate() on real SQLite: a failing step changes nothing, and a newer database still opens. */
import { migrate, MIGRATIONS } from '../migrations';
import { createTestDb } from './nodeSqlite';
import type { SqlExecutor } from '../sql';

const userVersion = async (db: SqlExecutor) => (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []))?.user_version;

describe('migrate rollback and downgrade', () => {
  it('rolls back every statement of a broken migration: user_version and rows are unchanged', async () => {
    const db = createTestDb();
    await migrate(db);
    await db.runAsync('INSERT INTO scripts (id, title, body, favorite, created_at, updated_at) VALUES (?, ?, ?, 0, 1, 1)', ['s1', 'Kept', 'body']);
    // The first statement succeeds, the second is invalid SQL: the whole step must be undone.
    MIGRATIONS.push(`UPDATE scripts SET title = 'changed'; ALTER TABLE scripts ADD COLUMN extra TEXT; THIS IS NOT SQL;`);
    try {
      await expect(migrate(db)).rejects.toThrow();
    } finally {
      MIGRATIONS.pop();
    }
    expect(await userVersion(db)).toBe(MIGRATIONS.length);
    expect(await db.getAllAsync('SELECT id, title FROM scripts', [])).toEqual([{ id: 's1', title: 'Kept' }]);
    const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(scripts)', []);
    expect(cols.map((c) => c.name)).not.toContain('extra');
    // Not left inside an open transaction: a normal write still works and the next launch migrates.
    expect(await migrate(db)).toBe(MIGRATIONS.length);
    await db.runAsync('UPDATE scripts SET body = ? WHERE id = ?', ['after', 's1']);
    expect(await db.getFirstAsync('SELECT body FROM scripts WHERE id = ?', ['s1'])).toEqual({ body: 'after' });
  });

  it('opens a database written by a newer app version (user_version 99) without throwing or migrating', async () => {
    const db = createTestDb();
    await migrate(db);
    await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?)', ['settings.v1', '{}']);
    await db.execAsync('PRAGMA user_version = 99');
    const exec = jest.spyOn(db, 'execAsync');
    expect(await migrate(db)).toBe(99);
    expect(exec).not.toHaveBeenCalled();
    expect(await userVersion(db)).toBe(99);
    expect(await db.getAllAsync('SELECT key FROM kv', [])).toEqual([{ key: 'settings.v1' }]);
  });

  it('treats a missing user_version row as a fresh database', async () => {
    const db = createTestDb();
    const noRow: SqlExecutor = { ...db, getFirstAsync: async () => null };
    expect(await migrate(noRow)).toBe(MIGRATIONS.length);
    expect(await userVersion(db)).toBe(MIGRATIONS.length);
  });
});
