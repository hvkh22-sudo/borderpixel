/* Test-only SqlExecutor backed by Node's built-in SQLite. */
import type { SqlExecutor, SqlValue } from '../sql';

const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    close(): void;
    prepare(sql: string): {
      run(...p: SqlValue[]): { changes: number | bigint };
      all(...p: SqlValue[]): unknown[];
      get(...p: SqlValue[]): unknown;
    };
  };
};

export function createTestDb(): SqlExecutor {
  return createFileTestDb(':memory:').db;
}

/** A file-backed test database, for tests that inspect the bytes SQLite leaves on disk. */
export function createFileTestDb(path: string): { db: SqlExecutor; close: () => void } {
  const db = new DatabaseSync(path);
  return { db: executor(db), close: () => db.close() };
}

function executor(db: InstanceType<typeof DatabaseSync>): SqlExecutor {
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params) {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    async getAllAsync<T>(sql: string, params: SqlValue[]) {
      return db.prepare(sql).all(...params).map((r) => ({ ...(r as object) })) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[]) {
      const r = db.prepare(sql).get(...params);
      return (r ? { ...(r as object) } : null) as T | null;
    },
  };
}
