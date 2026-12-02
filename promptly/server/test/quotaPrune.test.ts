import { describe, expect, it } from 'vitest';

import { dayCounterPrefix, pruneCacheBatch, PRUNE_CURSOR_KEY, staleDayKeys, type PrunableStorage } from '../src/quota';

describe('daily counter pruning', () => {
  it('recognizes per-day keys only', () => {
    expect(dayCounterPrefix('d:2026-11-01')).toBe('d:');
    expect(dayCounterPrefix('spend_free:2026-11-01')).toBe('spend_free:');
    expect(dayCounterPrefix('m:2026-11')).toBeNull(); // monthly quota: kept
    expect(dayCounterPrefix('lifetime_total')).toBeNull();
  });

  it("lists earlier days of the same counter, never today's, a later day, or another counter", () => {
    const keys = ['d:2026-10-30', 'd:2026-10-31', 'd:2026-11-01', 'b:2026-10-31', 'm:2026-10', 'd:2026-11-02'];
    expect(staleDayKeys(keys, 'd:2026-11-01')).toEqual(['d:2026-10-30', 'd:2026-10-31']);
    expect(staleDayKeys(keys, 'm:2026-11')).toEqual([]);
  });
});

/** Map-backed stand-in for Durable Object storage: ordered keys, prefix, startAfter, limit. */
function fakeStorage(initial: Record<string, unknown>) {
  const data = new Map<string, unknown>(Object.entries(initial));
  let listed = 0;
  const storage: PrunableStorage = {
    async list<T>({ prefix, startAfter, limit }: { prefix: string; startAfter?: string; limit: number }) {
      const keys = [...data.keys()].filter((k) => k.startsWith(prefix) && (startAfter === undefined || k > startAfter)).sort().slice(0, limit);
      listed += keys.length;
      return new Map(keys.map((k) => [k, data.get(k) as T]));
    },
    async get<T>(key: string) {
      return data.get(key) as T | undefined;
    },
    async put(key, value) {
      data.set(key, value);
    },
    async delete(keys) {
      for (const k of keys) data.delete(k);
    },
  };
  return { storage, data, listed: () => listed };
}

describe('cache pruning in bounded batches', () => {
  const entry = (expiresAt: number) => ({ value: 1, expiresAt });
  const key = (i: number) => `cache:k${String(i).padStart(4, '0')}`;

  it('reads at most one batch per call, however many entries exist', async () => {
    const f = fakeStorage(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [key(i), entry(i % 2 ? 50 : 500)])));
    await pruneCacheBatch(f.storage, 100, 64);
    expect(f.listed()).toBe(64);
    expect(f.data.size).toBe(1000 - 32 + 1); // 32 expired removed, cursor added
    expect(f.data.get(PRUNE_CURSOR_KEY)).toBe(key(63));
  });

  it('walks the whole cache over successive calls, removes every expired entry, then starts over', async () => {
    const f = fakeStorage({ ...Object.fromEntries(Array.from({ length: 300 }, (_, i) => [key(i), entry(i % 3 === 0 ? 50 : 500)])), 'd:2026-11-01': 7 });
    let removed = 0;
    for (let i = 0; i < 10; i++) removed += await pruneCacheBatch(f.storage, 100, 64);
    expect(removed).toBe(100);
    expect([...f.data.keys()].filter((k) => k.startsWith('cache:'))).toHaveLength(200);
    expect(f.data.get('d:2026-11-01')).toBe(7); // counters are never touched
    // The cursor wrapped: an entry that expires later is found on a following pass.
    f.data.set(key(1), entry(50));
    for (let i = 0; i < 6; i++) await pruneCacheBatch(f.storage, 100, 64);
    expect(f.data.has(key(1))).toBe(false);
  });

  it('never removes an entry that has not expired, and survives an empty cache', async () => {
    const f = fakeStorage({ [key(1)]: entry(101) });
    expect(await pruneCacheBatch(f.storage, 100)).toBe(0);
    expect(f.data.has(key(1))).toBe(true);
    expect(await pruneCacheBatch(fakeStorage({}).storage, 100)).toBe(0);
  });
});
