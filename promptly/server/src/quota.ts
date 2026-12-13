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
  /** Deletes a cache entry iff its stored value is exactly `value`, expired or not; returns whether it did. */
  cacheDeleteIf(scope: string, key: string, value: string): Promise<boolean>;
  /**
   * Deletes everything stored in `scope` (counters, cache, pending alarm) in one atomic step, and
   * returns the names of the cache entries it deleted (expired ones included). Idempotent. Atomic:
   * no other write to the scope can land between the listing and the deletion, so what the caller
   * learns is exactly what was erased.
   */
  eraseScope(scope: string): Promise<string[]>;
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
  /** Test helper: names of cache entries in `scope` starting with `prefix`, expired ones included. */
  async cacheKeys(scope: string, prefix: string) {
    const start = this.k(scope, prefix);
    return [...this.cache.keys()].filter((id) => id.startsWith(start)).map((id) => id.slice(scope.length + 1)).sort();
  }
  async cacheDeleteIf(scope: string, key: string, value: string) {
    const id = this.k(scope, key);
    if (this.cache.get(id)?.value !== value) return false;
    this.cache.delete(id);
    return true;
  }
  async eraseScope(scope: string) {
    const start = this.k(scope, '');
    const erased = [...this.cache.keys()].filter((id) => id.startsWith(start)).map((id) => id.slice(start.length));
    for (const m of [this.counters, this.cache]) for (const id of [...m.keys()]) if (id.startsWith(start)) m.delete(id);
    return erased.sort();
  }
  /** Test helper: how many entries of any kind `scope` holds. */
  scopeSize(scope: string): number {
    const start = this.k(scope, '');
    return [this.counters, this.cache].reduce((n, m) => n + [...m.keys()].filter((id) => id.startsWith(start)).length, 0);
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

/** Storage key listing the day-counter prefixes this object holds, so the nightly alarm knows what to scan. */
export const DAY_PREFIXES_KEY = 'day_prefixes';
/** Minutes after UTC midnight at which the day-counter alarm runs. */
const PRUNE_AFTER_MIDNIGHT_MS = 5 * 60_000;

/** The next UTC midnight after `now`, plus a few minutes, in epoch ms. */
export function nextDayPruneAt(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) + PRUNE_AFTER_MIDNIGHT_MS;
}

/** `2026-11-01` for the UTC day of `now`. */
export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Records that `key` (a per-day counter) exists in this object. Returns true when the prefix is
 * new, so the caller can make sure an alarm is set.
 */
export async function rememberDayPrefix(storage: PrunableStorage, key: string): Promise<boolean> {
  const prefix = dayCounterPrefix(key);
  if (!prefix) return false;
  const known = (await storage.get<string[]>(DAY_PREFIXES_KEY)) ?? [];
  if (known.includes(prefix)) return false;
  await storage.put(DAY_PREFIXES_KEY, [...known, prefix]);
  return true;
}

/**
 * Deletes every per-day counter from a day before `today` (UTC), for the prefixes recorded by
 * rememberDayPrefix. Returns how many day counters remain (today's), so the caller re-arms the
 * alarm only while there is something left to delete tomorrow. Without this, the last day's
 * counter of an IP address that never came back was kept for ever (privacy review 2026-12-10);
 * pruning on the next write only covered addresses that returned.
 */
export async function pruneDayCounters(storage: PrunableStorage, today: string): Promise<number> {
  const prefixes = (await storage.get<string[]>(DAY_PREFIXES_KEY)) ?? [];
  const keep: string[] = [];
  let remaining = 0;
  for (const prefix of prefixes) {
    const current = `${prefix}${today}`;
    let startAfter: string | undefined;
    let left = 0;
    for (;;) {
      const page = await storage.list<unknown>({ prefix, startAfter, limit: PRUNE_BATCH });
      const keys = [...page.keys()].filter((k) => dayCounterPrefix(k) === prefix);
      const old = keys.filter((k) => k < current);
      if (old.length) await storage.delete(old);
      left += keys.length - old.length;
      if (page.size < PRUNE_BATCH) break;
      startAfter = [...page.keys()][page.size - 1];
    }
    if (left) keep.push(prefix);
    remaining += left;
  }
  if (keep.length !== prefixes.length) {
    if (keep.length) await storage.put(DAY_PREFIXES_KEY, keep);
    else await storage.delete([DAY_PREFIXES_KEY]);
  }
  return remaining;
}
