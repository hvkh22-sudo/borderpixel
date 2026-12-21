import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { CONNECTION_PRAGMAS, compactDatabase } from '../storage/maintenance';
import { migrate } from '../storage/migrations';
import { FolderRepository, KeyValueStore, RecordingRepository, ScriptRepository } from '../storage/repositories';
import type { SqlExecutor } from '../storage/sql';

export interface Repositories {
  scripts: ScriptRepository;
  folders: FolderRepository;
  recordings: RecordingRepository;
  kv: KeyValueStore;
  /**
   * Runs `fn` in one exclusive transaction on its own connection (expo-sqlite
   * `withExclusiveTransactionAsync`), with repositories bound to it: committed if `fn` resolves,
   * rolled back if it throws. Other writes wait or fail with "database is locked" meanwhile, so keep
   * it short. Used by the backup import.
   */
  transaction<T>(fn: (repos: Omit<Repositories, 'transaction' | 'compact'>) => Promise<T>): Promise<T>;
  /**
   * Checkpoints the WAL and VACUUMs promptly.db on the shared connection (never inside
   * `transaction`), so deleted rows leave nothing readable on disk. Used by "Delete all my data".
   */
  compact(): Promise<void>;
}

type BoundRepositories = Omit<Repositories, 'transaction' | 'compact'>;

function bind(exec: SqlExecutor): BoundRepositories {
  const deps = { db: exec, newId: randomUUID, now: Date.now };
  return {
    scripts: new ScriptRepository(deps),
    folders: new FolderRepository(deps),
    recordings: new RecordingRepository(deps),
    kv: new KeyValueStore(exec),
  };
}

function adapt(db: SQLiteDatabase): SqlExecutor {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: async (sql, params) => {
      const r = await db.runAsync(sql, params);
      return { changes: r.changes };
    },
    getAllAsync: (sql, params) => db.getAllAsync(sql, params),
    getFirstAsync: (sql, params) => db.getFirstAsync(sql, params),
  };
}

let repos: Promise<Repositories> | null = null;

export function getRepositories(): Promise<Repositories> {
  if (!repos) {
    repos = (async () => {
      const db = await openDatabaseAsync('promptly.db');
      await db.execAsync(CONNECTION_PRAGMAS);
      const exec = adapt(db);
      await migrate(exec);
      return {
        ...bind(exec),
        transaction: async <T,>(fn: (r: BoundRepositories) => Promise<T>): Promise<T> => {
          let out: T | undefined;
          await db.withExclusiveTransactionAsync(async (txn) => {
            out = await fn(bind(adapt(txn)));
          });
          return out as T;
        },
        compact: () => compactDatabase(exec),
      };
    })();
    repos.catch(() => {
      repos = null;
    });
  }
  return repos;
}
