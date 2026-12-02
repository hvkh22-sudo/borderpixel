/**
 * Atomic usage counters. Production: one Durable Object per counter scope
 * (strongly consistent, single-threaded). Tests: in-memory implementation.
 */
export interface QuotaStore {
  /** Atomically increments `key` if the result stays <= limit. */
  consume(scope: string, key: string, limit: number): Promise<{ allowed: boolean; used: number }>;
  /** Undo one consume (upstream failure: the user is not charged). */
  refund(scope: string, key: string): Promise<void>;
  get(scope: string, key: string): Promise<number>;
  /** Adds to a floating-point counter (spend in micro-dollars stored as integer). */
  add(scope: string, key: string, amount: number): Promise<number>;
  /** Atomically adds `amount` iff the result stays <= limit (budget reservation). */
  reserve(scope: string, key: string, amount: number, limit: number): Promise<boolean>;
  /** Small JSON cache with TTL (entitlements). */
  cacheGet<T>(scope: string, key: string, now: number): Promise<T | null>;
  cachePut<T>(scope: string, key: string, value: T, expiresAt: number): Promise<void>;
  /** Atomically reads and deletes a cache entry (single-use integrity challenges). */
  cacheTake<T>(scope: string, key: string, now: number): Promise<T | null>;
  /** Atomically sets counter `key` to `value` iff value > current; returns whether it advanced. */
  advance(scope: string, key: string, value: number): Promise<boolean>;
}

export class MemoryQuotaStore implements QuotaStore {
  private counters = new Map<string, number>();
  private cache = new Map<string, { value: unknown; expiresAt: number }>();
  private k = (s: string, k: string) => `${s}|${k}`;

  async consume(scope: string, key: string, limit: number) {
    const id = this.k(scope, key);
    const used = this.counters.get(id) ?? 0;
    if (used + 1 > limit) return { allowed: false, used };
    this.counters.set(id, used + 1);
    return { allowed: true, used: used + 1 };
  }
  async refund(scope: string, key: string) {
    const id = this.k(scope, key);
    this.counters.set(id, Math.max(0, (this.counters.get(id) ?? 0) - 1));
  }
  async get(scope: string, key: string) {
    return this.counters.get(this.k(scope, key)) ?? 0;
  }
  async add(scope: string, key: string, amount: number) {
    const id = this.k(scope, key);
    const v = (this.counters.get(id) ?? 0) + amount;
    this.counters.set(id, v);
    return v;
  }
  async reserve(scope: string, key: string, amount: number, limit: number) {
    const id = this.k(scope, key);
    const v = (this.counters.get(id) ?? 0) + amount;
    if (v > limit) return false;
    this.counters.set(id, v);
    return true;
  }
  async cacheGet<T>(scope: string, key: string, now: number) {
    const e = this.cache.get(this.k(scope, key));
    return e && e.expiresAt > now ? (e.value as T) : null;
  }
  async cachePut<T>(scope: string, key: string, value: T, expiresAt: number) {
    this.cache.set(this.k(scope, key), { value, expiresAt });
  }
  async cacheTake<T>(scope: string, key: string, now: number) {
    const id = this.k(scope, key);
    const e = this.cache.get(id);
    this.cache.delete(id);
    return e && e.expiresAt > now ? (e.value as T) : null;
  }
  async advance(scope: string, key: string, value: number) {
    const id = this.k(scope, key);
    if (value <= (this.counters.get(id) ?? 0)) return false;
    this.counters.set(id, value);
    return true;
  }
}

/** Per-day counter keys end in the UTC day: `d:2026-11-01`, `spend_free:2026-11-01`. */
const DAY_KEY = /^(.*:)\d{4}-\d{2}-\d{2}$/;

/** `d:2026-11-01` → `d:`; null for keys that are not per-day counters. */
export function dayCounterPrefix(key: string): string | null {
  return DAY_KEY.exec(key)?.[1] ?? null;
}

/** Keys of the same daily counter for days before `current`'s day. */
export function staleDayKeys(keys: string[], current: string): string[] {
  const prefix = dayCounterPrefix(current);
  if (!prefix) return [];
  return keys.filter((k) => k !== current && dayCounterPrefix(k) === prefix && k < current);
}

/** The part of Durable Object storage the cache pruner needs (so it can be tested with a fake). */
export interface PrunableStorage {
  list<T>(opts: { prefix: string; startAfter?: string; limit: number }): Promise<Map<string, T>>;
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(keys: string[]): Promise<unknown>;
}

export const CACHE_PREFIX = 'cache:';
/** Where the next pruning batch starts (not under the cache prefix, so it is never listed as an entry). */
export const PRUNE_CURSOR_KEY = 'prune_cursor';
export const PRUNE_BATCH = 128;

/**
 * Removes expired cache entries a bounded batch at a time, walking the keys in order across calls
 * (the cursor wraps at the end). Each write to the cache costs at most `batch` reads however many
 * entries exist; before this, every attestation listed every key of every user (security review
 * 2026-11-30). An expired entry is never served anyway (readers check expiresAt), so pruning late
 * only affects storage size.
 */
export async function pruneCacheBatch(storage: PrunableStorage, now: number, batch = PRUNE_BATCH): Promise<number> {
  const cursor = await storage.get<string>(PRUNE_CURSOR_KEY);
  const entries = await storage.list<{ expiresAt: number }>({ prefix: CACHE_PREFIX, startAfter: cursor, limit: batch });
  const keys = [...entries.keys()];
  const expired = [...entries].filter(([, e]) => e && e.expiresAt <= now).map(([k]) => k);
  if (expired.length) await storage.delete(expired);
  // A short page means the end was reached: start over next time.
  const next = keys.length < batch ? undefined : keys[keys.length - 1];
  if (next !== cursor) {
    if (next === undefined) await storage.delete([PRUNE_CURSOR_KEY]);
    else await storage.put(PRUNE_CURSOR_KEY, next);
  }
  return expired.length;
}
