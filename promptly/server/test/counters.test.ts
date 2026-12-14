/**
 * The Durable Object in src/index.ts (quota primitives, cache, the data-deletion erase and the nightly
 * day-counter alarm), run in Node against a Map-backed fake of DurableObjectState. `cloudflare:workers`
 * is aliased to test/stubs/cloudflare-workers.ts in vitest.config.ts. Nothing here touches the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import worker, { Counters, type Env } from '../src/index';
import { CACHE_PREFIX, DAY_PREFIXES_KEY, PRUNE_BATCH } from '../src/quota';

/** Ordered keys, prefix / startAfter / limit listing, one alarm slot: the parts of DO storage the code uses. */
function fakeState(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  let alarm: number | null = null;
  let alarmsSet = 0;
  const storage = {
    async get<T>(key: string) {
      return data.get(key) as T | undefined;
    },
    async put(key: string, value: unknown) {
      data.set(key, value);
    },
    async delete(keys: string | string[]) {
      if (typeof keys === 'string') return data.delete(keys);
      let n = 0;
      for (const k of keys) if (data.delete(k)) n++;
      return n;
    },
    async list<T>({ prefix = '', startAfter, limit = Infinity }: { prefix?: string; startAfter?: string; limit?: number } = {}) {
      const keys = [...data.keys()]
        .filter((k) => k.startsWith(prefix) && (startAfter === undefined || k > startAfter))
        .sort()
        .slice(0, limit);
      return new Map(keys.map((k) => [k, data.get(k) as T]));
    },
    async getAlarm() {
      return alarm;
    },
    async setAlarm(at: number) {
      alarm = at;
      alarmsSet++;
    },
    async deleteAlarm() {
      alarm = null;
    },
    async deleteAll() {
      data.clear();
    },
  };
  return {
    state: { storage } as unknown as DurableObjectState,
    data,
    alarm: () => alarm,
    alarmsSet: () => alarmsSet,
    /** The runtime clears the alarm before running the handler. */
    clearAlarm: () => {
      alarm = null;
    },
  };
}

function counters(initial: Record<string, unknown> = {}) {
  const f = fakeState(initial);
  const c = new Counters(f.state, {} as Env);
  return { c, ...f, fireAlarm: async () => (f.clearAlarm(), c.alarm()) };
}

const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at('2026-11-02T10:00:00Z');
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Counters: quota primitives', () => {
  it('consume allows up to the limit, then refuses without counting; refund never goes below 0', async () => {
    const { c, data } = counters();
    expect(await c.consume('m:2026-11', 2)).toEqual({ allowed: true, used: 1 });
    expect(await c.consume('m:2026-11', 2)).toEqual({ allowed: true, used: 2 });
    expect(await c.consume('m:2026-11', 2)).toEqual({ allowed: false, used: 2 });
    expect(data.get('m:2026-11')).toBe(2);
    await c.refund('m:2026-11');
    expect(await c.read('m:2026-11')).toBe(1);
    await c.refund('m:2026-11');
    await c.refund('m:2026-11');
    expect(await c.read('m:2026-11')).toBe(0);
  });

  it('a limit of 0 refuses the first request', async () => {
    const { c, data } = counters();
    expect(await c.consume('m:2026-11', 0)).toEqual({ allowed: false, used: 0 });
    expect(data.has('m:2026-11')).toBe(false);
  });

  it('reserve accepts exactly up to the limit and refuses past it, leaving the total unchanged', async () => {
    const { c, data } = counters();
    expect(await c.reserve('spend:2026-11-02', 0.6, 1)).toBe(true);
    expect(await c.reserve('spend:2026-11-02', 0.4, 1)).toBe(true);
    expect(await c.reserve('spend:2026-11-02', 0.01, 1)).toBe(false);
    expect(data.get('spend:2026-11-02')).toBe(1);
    // A first reservation above the limit stores nothing.
    expect(await c.reserve('spend_free:2026-11-02', 2, 1)).toBe(false);
    expect(data.has('spend_free:2026-11-02')).toBe(false);
  });

  it('add accumulates (negative amounts settle a reservation), and read is 0 for an unknown key', async () => {
    const { c } = counters();
    expect(await c.read('spend:2026-11-02')).toBe(0);
    expect(await c.add('spend:2026-11-02', 0.5)).toBe(0.5);
    expect(await c.add('spend:2026-11-02', -0.2)).toBeCloseTo(0.3);
  });

  it('advance only moves forward (App Attest sign counter)', async () => {
    const { c } = counters();
    expect(await c.advance('aa_counter:k', 3)).toBe(true);
    expect(await c.advance('aa_counter:k', 3)).toBe(false);
    expect(await c.advance('aa_counter:k', 2)).toBe(false);
    expect(await c.advance('aa_counter:k', 4)).toBe(true);
    expect(await c.read('aa_counter:k')).toBe(4);
  });
});

describe('Counters: cache entries', () => {
  it('cacheGet returns a live entry and null once it has expired', async () => {
    const { c } = counters();
    const exp = Date.now() + 1000;
    await c.cachePut('entitlement', { plan: 'free' }, exp);
    expect(await c.cacheGet('entitlement', exp - 1)).toEqual({ plan: 'free' });
    expect(await c.cacheGet('entitlement', exp)).toBeNull();
    expect(await c.cacheGet('missing', 0)).toBeNull();
  });

  it('cacheTake removes the entry whether or not it was still live (one-time challenges)', async () => {
    const { c, data } = counters();
    const exp = Date.now() + 1000;
    await c.cachePut('challenge:a', 'n1', exp);
    await c.cachePut('challenge:b', 'n2', exp);
    expect(await c.cacheTake('challenge:a', exp - 1)).toBe('n1');
    expect(await c.cacheTake('challenge:a', exp - 1)).toBeNull();
    expect(await c.cacheTake('challenge:b', exp + 1)).toBeNull();
    expect(data.has(`${CACHE_PREFIX}challenge:b`)).toBe(false);
  });

  it('cacheDeleteIf deletes only when the stored value matches', async () => {
    const { c, data } = counters();
    await c.cachePut('aa_owner:k', 'user-a', Date.now() + 1000);
    expect(await c.cacheDeleteIf('aa_owner:k', 'user-b')).toBe(false);
    expect(data.has(`${CACHE_PREFIX}aa_owner:k`)).toBe(true);
    expect(await c.cacheDeleteIf('aa_owner:k', 'user-a')).toBe(true);
    expect(data.has(`${CACHE_PREFIX}aa_owner:k`)).toBe(false);
  });

  it('cachePut removes already-expired entries as it writes', async () => {
    const now = Date.now();
    const { c, data } = counters({ [`${CACHE_PREFIX}old`]: { value: 1, expiresAt: now - 1 }, [`${CACHE_PREFIX}live`]: { value: 2, expiresAt: now + 60_000 } });
    await c.cachePut('new', 3, now + 60_000);
    expect(data.has(`${CACHE_PREFIX}old`)).toBe(false);
    expect(data.has(`${CACHE_PREFIX}live`)).toBe(true);
    expect(data.has(`${CACHE_PREFIX}new`)).toBe(true);
  });
});

describe('Counters: day counters are short-lived (privacy policy retention)', () => {
  it("the first write of a day deletes that counter's earlier days and arms the nightly alarm once", async () => {
    const { c, data, alarm, alarmsSet } = counters({ 'd:2026-10-31': 5, 'd:2026-11-01': 3, 'b:2026-11-01': 2, 'm:2026-11': 9 });
    await c.consume('d:2026-11-02', 40);
    expect(data.has('d:2026-10-31')).toBe(false);
    expect(data.has('d:2026-11-01')).toBe(false);
    expect(data.get('b:2026-11-01')).toBe(2); // another counter: left to its own write or the alarm
    expect(data.get('m:2026-11')).toBe(9); // monthly quota: kept
    expect(data.get(DAY_PREFIXES_KEY)).toEqual(['d:']);
    expect(new Date(alarm()!).toISOString()).toBe('2026-11-03T00:05:00.000Z');
    await c.consume('d:2026-11-02', 40);
    await c.add('spend:2026-11-02', 0.1);
    expect(alarmsSet()).toBe(1);
  });

  it('the alarm deletes every earlier day key, keeps monthly counters, and does not re-arm when nothing is left', async () => {
    const { c, data, alarm, fireAlarm } = counters({ 'm:2026-11': 9, lifetime_total: 4 });
    await c.consume('d:2026-11-02', 40);
    await c.add('spend_free:2026-11-02', 0.4);
    at('2026-11-03T00:05:00Z');
    await fireAlarm();
    expect([...data.keys()].sort()).toEqual(['lifetime_total', 'm:2026-11']);
    expect(alarm()).toBeNull();
  });

  it("the alarm keeps today's counters and re-arms for the next night while they remain", async () => {
    const { c, data, alarm, fireAlarm } = counters();
    await c.consume('d:2026-11-02', 40);
    at('2026-11-03T00:01:00Z');
    data.set('d:2026-11-03', 1); // a request just after midnight, before the alarm ran
    at('2026-11-03T00:05:00Z');
    await fireAlarm();
    expect(data.has('d:2026-11-02')).toBe(false);
    expect(data.get('d:2026-11-03')).toBe(1);
    expect(new Date(alarm()!).toISOString()).toBe('2026-11-04T00:05:00.000Z');
  });
});

describe('Counters: eraseScope (data deletion request)', () => {
  it('removes every key and the alarm, and names the cache entries it deleted', async () => {
    const { c, data, alarm } = counters();
    await c.consume('m:2026-11', 5);
    await c.consume('d:2026-11-02', 40);
    await c.cachePut('entitlement', { plan: 'free' }, Date.now() + 60_000);
    await c.cachePut('aa_key:k1', { pub: 'x' }, Date.now() + 60_000);
    await c.advance('aa_counter:k1', 7);
    expect(alarm()).not.toBeNull();
    expect((await c.eraseScope()).sort()).toEqual(['aa_key:k1', 'entitlement']);
    expect(data.size).toBe(0);
    expect(alarm()).toBeNull();
  });

  it('names every cache entry even when there are more than one listing page', async () => {
    const n = PRUNE_BATCH * 2 + 3;
    const initial = Object.fromEntries(Array.from({ length: n }, (_, i) => [`${CACHE_PREFIX}k${String(i).padStart(4, '0')}`, { value: i, expiresAt: 0 }]));
    const { c, data } = counters({ ...initial, 'm:2026-11': 1 });
    const erased = await c.eraseScope();
    expect(erased).toHaveLength(n);
    expect(new Set(erased).size).toBe(n);
    expect(data.size).toBe(0);
  });

  it('an empty scope erases cleanly', async () => {
    const { c } = counters();
    expect(await c.eraseScope()).toEqual([]);
  });
});

describe('Worker entry: Durable Object routing', () => {
  /** One Counters instance per scope name, like idFromName → get. */
  function fakeNamespace() {
    const scopes = new Map<string, ReturnType<typeof counters>>();
    let gets = 0;
    const scope = (name: string) => {
      let s = scopes.get(name);
      if (!s) scopes.set(name, (s = counters()));
      return s;
    };
    const ns = {
      idFromName: (name: string) => ({ name }),
      get: (id: { name: string }) => (gets++, scope(id.name).c),
    } as unknown as Env['COUNTERS'];
    return { ns, scope, gets: () => gets };
  }

  const USER = '$RCAnonymousID:abcdef0123456789';
  const OTHER = '$RCAnonymousID:0123456789abcdef';
  const TOKEN = 'a'.repeat(40);

  it('with AI switched off, an AI request is refused and no counter is touched', async () => {
    const f = fakeNamespace();
    const env = { COUNTERS: f.ns } as unknown as Env;
    const r = await worker.fetch(
      new Request('https://ai.example/v1/studio', { method: 'POST', headers: { 'x-app-user-id': USER }, body: '{}' }),
      env,
    );
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'temporarily_unavailable' });
    expect(f.gets()).toBe(0);
  });

  it("the deletion route erases that user's object and leaves other users untouched", async () => {
    const f = fakeNamespace();
    await f.scope(`user:${USER}`).c.consume('m:2026-11', 5);
    await f.scope(`user:${USER}`).c.cachePut('entitlement', { plan: 'free' }, Date.now() + 60_000);
    await f.scope(`user:${OTHER}`).c.consume('m:2026-11', 5);
    const env = { COUNTERS: f.ns, ADMIN_TOKEN: TOKEN } as unknown as Env;
    const r = await worker.fetch(
      new Request('https://ai.example/admin/delete-user', {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ userId: USER }),
      }),
      env,
    );
    expect(r.status).toBe(200);
    expect(f.scope(`user:${USER}`).data.size).toBe(0);
    expect(f.scope(`user:${OTHER}`).data.get('m:2026-11')).toBe(1);
  });
});
