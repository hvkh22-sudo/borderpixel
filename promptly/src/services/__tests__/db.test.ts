/**
 * @jest-environment node
 */
/* getRepositories(): one shared open, migrations once, and a failed open is retried. */
import type { SqlValue } from '../../storage/sql';

const mockOpen = jest.fn();
const mockMigrate = jest.fn();

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: (...a: unknown[]) => mockOpen(...a) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
jest.mock('../../storage/migrations', () => ({ migrate: (...a: unknown[]) => mockMigrate(...a) }));

function fakeDb() {
  return {
    execAsync: jest.fn(async (_sql: string) => undefined),
    runAsync: jest.fn(async (_sql: string, _p: SqlValue[]) => ({ changes: 3, lastInsertRowId: 9 })),
    getAllAsync: jest.fn(async (_sql: string, _p: SqlValue[]) => [{ a: 1 }]),
    getFirstAsync: jest.fn(async (_sql: string, _p: SqlValue[]) => ({ a: 2 })),
  };
}

function load(): typeof import('../db') {
  let mod!: typeof import('../db');
  jest.isolateModules(() => {
    mod = require('../db');
  });
  return mod;
}

beforeEach(() => {
  mockOpen.mockReset();
  mockMigrate.mockReset().mockResolvedValue(5);
});

describe('getRepositories', () => {
  it('opens the database once, enables WAL, foreign keys and secure_delete, and migrates once', async () => {
    const db = fakeDb();
    mockOpen.mockResolvedValue(db);
    const { getRepositories } = load();
    const [a, b] = await Promise.all([getRepositories(), getRepositories()]);
    expect(a).toBe(b);
    expect(await getRepositories()).toBe(a);
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockOpen).toHaveBeenCalledWith('promptly.db');
    expect(db.execAsync).toHaveBeenCalledWith('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
    expect(mockMigrate).toHaveBeenCalledTimes(1);
    expect(Object.keys(a).sort()).toEqual(['compact', 'folders', 'kv', 'recordings', 'scripts', 'transaction']);
  });

  it('runs a transaction on the exclusive connection and returns its result', async () => {
    const db = fakeDb();
    const txn = fakeDb();
    const withTxn = jest.fn(async (task: (t: typeof txn) => Promise<void>) => task(txn));
    mockOpen.mockResolvedValue({ ...db, withExclusiveTransactionAsync: withTxn });
    const { getRepositories } = load();
    const repos = await getRepositories();
    const out = await repos.transaction(async (r) => {
      await r.kv.set('k', 'v');
      return 'done';
    });
    expect(out).toBe('done');
    expect(withTxn).toHaveBeenCalledTimes(1);
    // Writes inside the transaction go to the transaction's connection, not the shared one.
    expect(txn.runAsync).toHaveBeenCalled();
    expect(db.runAsync).not.toHaveBeenCalled();
  });

  it('compacts on the shared connection, outside any transaction: checkpoint, VACUUM, checkpoint', async () => {
    const db = fakeDb();
    const withTxn = jest.fn();
    mockOpen.mockResolvedValue({ ...db, withExclusiveTransactionAsync: withTxn });
    const { getRepositories } = load();
    const repos = await getRepositories();
    db.execAsync.mockClear();
    await repos.compact();
    expect(db.execAsync.mock.calls.map((c) => c[0])).toEqual(['PRAGMA wal_checkpoint(TRUNCATE)', 'VACUUM', 'PRAGMA wal_checkpoint(TRUNCATE)']);
    expect(withTxn).not.toHaveBeenCalled();
  });

  it('propagates a failure from inside the transaction', async () => {
    const txn = fakeDb();
    mockOpen.mockResolvedValue({ ...fakeDb(), withExclusiveTransactionAsync: async (task: (t: typeof txn) => Promise<void>) => task(txn) });
    const { getRepositories } = load();
    const repos = await getRepositories();
    await expect(repos.transaction(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
  });

  it('retries after a failed open: the second call opens again and migrates once', async () => {
    const db = fakeDb();
    mockOpen.mockRejectedValueOnce(new Error('disk I/O error')).mockResolvedValueOnce(db);
    const { getRepositories } = load();
    await expect(getRepositories()).rejects.toThrow('disk I/O error');
    // The rejected promise is dropped on the next microtask; wait for it.
    await Promise.resolve();
    const repos = await getRepositories();
    expect(repos.scripts).toBeDefined();
    expect(mockOpen).toHaveBeenCalledTimes(2);
    expect(mockMigrate).toHaveBeenCalledTimes(1);
  });

  it('retries after a failed migration instead of caching the failure', async () => {
    mockOpen.mockResolvedValue(fakeDb());
    mockMigrate.mockRejectedValueOnce(new Error('migration failed')).mockResolvedValueOnce(5);
    const { getRepositories } = load();
    await expect(getRepositories()).rejects.toThrow('migration failed');
    await Promise.resolve();
    await expect(getRepositories()).resolves.toBeDefined();
    expect(mockMigrate).toHaveBeenCalledTimes(2);
  });

  it('adapts expo-sqlite to SqlExecutor (changes only, rows passed through)', async () => {
    const db = fakeDb();
    mockOpen.mockResolvedValue(db);
    const { getRepositories } = load();
    await getRepositories();
    const exec = mockMigrate.mock.calls[0]![0] as import('../../storage/sql').SqlExecutor;
    await exec.execAsync('SELECT 1');
    expect(db.execAsync).toHaveBeenLastCalledWith('SELECT 1');
    expect(await exec.runAsync('UPDATE t SET a = ?', [1])).toEqual({ changes: 3 });
    expect(db.runAsync).toHaveBeenCalledWith('UPDATE t SET a = ?', [1]);
    expect(await exec.getAllAsync('SELECT a FROM t', [])).toEqual([{ a: 1 }]);
    expect(await exec.getFirstAsync('SELECT a FROM t WHERE a = ?', [2])).toEqual({ a: 2 });
    expect(db.getFirstAsync).toHaveBeenCalledWith('SELECT a FROM t WHERE a = ?', [2]);
  });
});
