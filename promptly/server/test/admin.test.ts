import { describe, expect, it, vi } from 'vitest';

// Real App Attest attestations need Apple's certificate chain. Key registration is exercised through
// the real /v1/integrity/attest route; only the certificate verification is replaced, so the test
// sees exactly what the route stores when Apple's check passes.
vi.mock('../src/appAttest', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/appAttest')>();
  return {
    ...mod,
    verifyAttestation: async (input: { keyId: string }) => ({
      keyId: input.keyId,
      publicKeySpki: 'c3BraQ==',
      environment: 'production' as const,
      receipt: new Uint8Array(),
    }),
  };
});

import { ADMIN_DELETE_PATH, eraseUser, handleAdmin, type AdminDeps } from '../src/admin';
import { handle, type Deps } from '../src/handler';
import { APP_ATTEST_INDEX_GRACE_MS, APP_ATTEST_INDEX_PREFIX, ATTESTED_KEY_TTL_MS, INTEGRITY_DEFAULTS } from '../src/integrity';
import { MemoryQuotaStore, type QuotaStore } from '../src/quota';

const NOW = Date.UTC(2026, 9, 20, 12);
const MONTH = 'm:2026-10';
const DAY = '2026-10-20';
const TOKEN = 'a'.repeat(24) + '0123456789abcdef0123456789abcdef'; // 56 chars
const ALICE = '$RCAnonymousID:alice0123456789';
const BOB = '$RCAnonymousID:bob00123456789ab';
const KEY_A = 'A'.repeat(42) + 'a=';
const KEY_B = 'B'.repeat(42) + 'b=';
const IP = '1.2.3.4';

/** Records which scopes each store call touches, so tests can prove the admin route stays out of IP/global scopes. */
function recording(store: MemoryQuotaStore) {
  const calls: { method: string; scope: string }[] = [];
  const proxy = new Proxy(store, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), scope: String(args[0]) });
        return (v as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as QuotaStore;
  return { proxy, calls };
}

function setup(opts: { adminToken?: string } = {}) {
  const logs: Record<string, string | number>[] = [];
  const store = new MemoryQuotaStore();
  const rec = recording(store);
  const deps: Deps = {
    store: rec.proxy,
    llm: { complete: async () => ({ text: 'ok', inputTokens: 10, outputTokens: 10 }) },
    entitlement: async () => ({ plan: 'free', creditPacks: 0 }),
    now: () => NOW,
    config: {
      freePerMonth: 100,
      proPerMonth: 100,
      lifetimeGrant: 100,
      creditPackSize: 10,
      ipPerDay: 1000,
      dailyBudgetUsd: 100,
      inputUsdPerMTok: 4,
      outputUsdPerMTok: 20,
      maxOutputTokens: 1000,
      freeBudgetShare: 1,
    },
    log: (e) => logs.push(e),
    integrity: {
      config: {
        mode: 'report',
        appleAppId: 'TEAMID1234.app.promptly.test',
        allowDevelopmentKeys: false,
        androidPackage: null,
        androidCertDigests: [],
        ...INTEGRITY_DEFAULTS,
      },
    },
  };
  const admin: AdminDeps = { store: rec.proxy, adminToken: 'adminToken' in opts ? opts.adminToken : TOKEN, log: (e) => logs.push(e) };
  /** Same composition as the Worker's fetch in src/index.ts: the admin route first, then the public API. */
  const route = async (r: Request) => (await handleAdmin(r, admin)) ?? (await handle(r, deps));
  return { deps, admin, store, calls: rec.calls, logs, route };
}

const adminReq = (body: unknown, token: string | null = TOKEN, init: { method?: string; path?: string; headers?: Record<string, string> } = {}) =>
  new Request(`https://ai.example${init.path ?? ADMIN_DELETE_PATH}`, {
    method: init.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': IP,
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...init.headers,
    },
    body: (init.method ?? 'POST') === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });

const apiReq = (path: string, user: string, body?: string, method = body === undefined ? 'GET' : 'POST') =>
  new Request(`https://ai.example${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-app-user-id': user, 'cf-connecting-ip': IP },
    body,
  });

async function registerKey(ctx: ReturnType<typeof setup>, user: string, keyId: string) {
  const c = await ctx.route(apiReq('/v1/integrity/challenge', user, ''));
  expect(c.status).toBe(200);
  const { challenge } = (await c.json()) as { challenge: string };
  const r = await ctx.route(apiReq('/v1/integrity/attest', user, JSON.stringify({ keyId, attestation: 'AAAA', challenge })));
  expect(r.status).toBe(200);
}

async function useStudio(ctx: ReturnType<typeof setup>, user: string) {
  const r = await ctx.route(apiReq('/v1/studio', user, JSON.stringify({ tool: 'improve', script: 'A script.' })));
  expect(r.status).toBe(200);
}

describe('admin delete-user: disabled unless a strong ADMIN_TOKEN is set', () => {
  it('answers exactly like an unknown path when ADMIN_TOKEN is unset', async () => {
    const ctx = setup({ adminToken: undefined });
    expect(await handleAdmin(adminReq({ userId: ALICE }), ctx.admin)).toBeNull();
    // With an app user id the public API answers 404 for unknown paths; the disabled route is identical.
    const viaRoute = await ctx.route(adminReq({ userId: ALICE }, TOKEN, { headers: { 'x-app-user-id': ALICE } }));
    const unknown = await ctx.route(adminReq({ userId: ALICE }, TOKEN, { path: '/admin/nope', headers: { 'x-app-user-id': ALICE } }));
    expect(viaRoute.status).toBe(404);
    expect(await viaRoute.json()).toEqual(await unknown.json());
    // And without one, both get the public API's generic 401.
    const bare = await ctx.route(adminReq({ userId: ALICE }));
    const bareUnknown = await ctx.route(adminReq({ userId: ALICE }, TOKEN, { path: '/admin/nope' }));
    expect([bare.status, await bare.text()]).toEqual([bareUnknown.status, await bareUnknown.text()]);
  });

  it('is disabled when ADMIN_TOKEN is empty or shorter than 32 characters', async () => {
    for (const weak of ['', 'x'.repeat(31)]) {
      const ctx = setup({ adminToken: weak });
      expect(await handleAdmin(adminReq({ userId: ALICE }, weak), ctx.admin)).toBeNull();
      expect((await ctx.route(adminReq({ userId: ALICE }, weak, { headers: { 'x-app-user-id': ALICE } }))).status).toBe(404);
    }
    const ok = setup({ adminToken: 'x'.repeat(32) });
    expect((await ok.route(adminReq({ userId: ALICE }, 'x'.repeat(32)))).status).toBe(200);
  });
});

describe('admin delete-user: authentication and validation', () => {
  it('answers 401 with no detail for a missing, malformed or wrong token, and erases nothing', async () => {
    const c = setup();
    await useStudio(c, ALICE);
    const attempts = [
      adminReq({ userId: ALICE }, null),
      adminReq({ userId: ALICE }, TOKEN.slice(0, -1)),
      adminReq({ userId: ALICE }, TOKEN + 'x'),
      adminReq({ userId: ALICE }, TOKEN, { headers: { authorization: TOKEN } }), // no "Bearer "
      adminReq({ userId: ALICE }, TOKEN, { headers: { authorization: `Basic ${TOKEN}` } }),
    ];
    for (const a of attempts) {
      const r = await c.route(a);
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: 'unauthorized' });
    }
    expect(await c.store.get(`user:${ALICE}`, MONTH)).toBe(1);
  });

  it('rejects a user id the public API would not accept (same validator), and bad bodies', async () => {
    const c = setup();
    for (const userId of ['short', 'bad id with spaces', 'x'.repeat(129), 'user|pipe1234', 42, null, undefined]) {
      const r = await c.route(adminReq({ userId }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: 'invalid_user_id' });
    }
    expect((await c.route(adminReq('{not json'))).status).toBe(400);
    expect((await c.route(adminReq('x'.repeat(70_000)))).status).toBe(413);
  });
});

describe('admin delete-user: erasure', () => {
  it('erases the user scope and the shared key-ownership records, leaving other users untouched', async () => {
    const c = setup();
    await registerKey(c, ALICE, KEY_A);
    await registerKey(c, BOB, KEY_B);
    await useStudio(c, ALICE);
    await useStudio(c, BOB);
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_A}`, NOW)).toBe(ALICE);
    const logsBefore = c.logs.length;

    const r = await c.route(adminReq({ userId: ALICE }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ erased: true });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();

    // Everything in Alice's own scope is gone: quota, entitlement cache, key record, counters, index.
    expect(c.store.scopeSize(`user:${ALICE}`)).toBe(0);
    expect(await c.store.cacheKeys(`user:${ALICE}`, APP_ATTEST_INDEX_PREFIX)).toEqual([]);
    // The shared ownership record is gone, so the key is no longer linked to Alice anywhere.
    expect(await c.store.cacheKeys('integrity', `aakey_owner:${KEY_A}`)).toEqual([]);

    // Bob is untouched.
    expect(await c.store.get(`user:${BOB}`, MONTH)).toBe(1);
    expect(await c.store.cacheGet(`user:${BOB}`, 'entitlement', NOW)).not.toBeNull();
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_B}`, NOW)).toBe(BOB);
    expect(await c.store.cacheKeys(`user:${BOB}`, APP_ATTEST_INDEX_PREFIX)).toEqual([`${APP_ATTEST_INDEX_PREFIX}${KEY_B}`]);

    // IP day counters and global spend totals carry no user id and are kept (pruned daily / aggregate).
    expect(await c.store.get(`ip:${IP}`, `d:${DAY}`)).toBe(2);
    expect(await c.store.get('global', `spend:${DAY}`)).toBeGreaterThan(0);

    // The admin call itself touched no IP or global scope (no quota, no rate limit counters).
    const adminCalls = c.calls.slice(c.calls.findIndex((x) => x.method === 'eraseScope'));
    expect(adminCalls.every((x) => x.scope === `user:${ALICE}` || x.scope === 'integrity')).toBe(true);

    // Nothing logged contains the user id.
    expect(JSON.stringify(c.logs.slice(logsBefore))).not.toContain('alice');
  });

  it('is idempotent: a second call, or a call for an id never seen, answers the same', async () => {
    const c = setup();
    await useStudio(c, ALICE);
    for (const userId of [ALICE, ALICE, '$RCAnonymousID:never0seen00000']) {
      const r = await c.route(adminReq({ userId }));
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ erased: true });
    }
  });

  it('deletes an expired ownership record too, but never one that points at another user', async () => {
    const c = setup();
    // Expired binding, still physically stored until the rolling pruner reaches it.
    await c.store.cachePut(`user:${ALICE}`, `${APP_ATTEST_INDEX_PREFIX}${KEY_A}`, 1, NOW - 1);
    await c.store.cachePut('integrity', `aakey_owner:${KEY_A}`, ALICE, NOW - 1);
    // Alice's index names KEY_B, but the key now belongs to Bob: it must survive.
    await c.store.cachePut(`user:${ALICE}`, `${APP_ATTEST_INDEX_PREFIX}${KEY_B}`, 1, NOW + 1e9);
    await c.store.cachePut('integrity', `aakey_owner:${KEY_B}`, BOB, NOW + 1e9);

    expect((await c.route(adminReq({ userId: ALICE }))).status).toBe(200);
    expect(await c.store.cacheKeys('integrity', 'aakey_owner:')).toEqual([`aakey_owner:${KEY_B}`]);
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_B}`, NOW)).toBe(BOB);
  });

  it('finds ownership records written before the index existed through the per-user key records', async () => {
    const c = setup();
    await c.store.cachePut(`user:${ALICE}`, `aakey:${KEY_A}`, { publicKeySpki: 'x', environment: 'production' }, NOW + 1e9);
    await c.store.cachePut('integrity', `aakey_owner:${KEY_A}`, ALICE, NOW + 1e9);
    expect((await c.route(adminReq({ userId: ALICE }))).status).toBe(200);
    expect(await c.store.cacheKeys('integrity', 'aakey_owner:')).toEqual([]);
  });

  it('after erasure the key can be registered again (no stale binding to the erased id)', async () => {
    const c = setup();
    await registerKey(c, ALICE, KEY_A);
    expect((await c.route(adminReq({ userId: ALICE }))).status).toBe(200);
    await registerKey(c, BOB, KEY_A);
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_A}`, NOW)).toBe(BOB);
  });
});

describe('App Attest key registration writes the per-user ownership index', () => {
  it('records the key id in the user scope when the shared ownership record is created', async () => {
    const c = setup();
    await registerKey(c, ALICE, KEY_A);
    expect(await c.store.cacheKeys(`user:${ALICE}`, APP_ATTEST_INDEX_PREFIX)).toEqual([`${APP_ATTEST_INDEX_PREFIX}${KEY_A}`]);
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_A}`, NOW)).toBe(ALICE);
    // The index is written before the shared record, so a failure in between never leaves an unindexed binding.
    const order = c.calls.filter((x) => x.method === 'cachePut' && (x.scope === 'integrity' || x.scope === `user:${ALICE}`)).map((x) => x.scope);
    expect(order.slice(-3)).toEqual([`user:${ALICE}`, 'integrity', `user:${ALICE}`]);
    // Registering the same key again does not duplicate it.
    await registerKey(c, ALICE, KEY_A);
    expect(await c.store.cacheKeys(`user:${ALICE}`, APP_ATTEST_INDEX_PREFIX)).toEqual([`${APP_ATTEST_INDEX_PREFIX}${KEY_A}`]);
  });

  it('the index entry expires with the key binding (plus a short grace), so the cache pruner removes it', async () => {
    const c = setup();
    await registerKey(c, ALICE, KEY_A);
    const idx = `${APP_ATTEST_INDEX_PREFIX}${KEY_A}`;
    expect(await c.store.cacheGet(`user:${ALICE}`, idx, NOW + ATTESTED_KEY_TTL_MS + APP_ATTEST_INDEX_GRACE_MS - 1)).not.toBeNull();
    expect(await c.store.cacheGet(`user:${ALICE}`, idx, NOW + ATTESTED_KEY_TTL_MS + APP_ATTEST_INDEX_GRACE_MS)).toBeNull();
    // It outlives the shared ownership record, so erasure can still find that record until it is pruned.
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_A}`, NOW + ATTESTED_KEY_TTL_MS)).toBeNull();
    expect(APP_ATTEST_INDEX_GRACE_MS).toBeGreaterThan(0);
    expect(APP_ATTEST_INDEX_GRACE_MS).toBeLessThanOrEqual(31 * 24 * 60 * 60 * 1000);
  });
});

describe('admin delete-user: a failure after the scope erase stays retryable', () => {
  it('answers 503 and puts the key ids back, so the repeated request deletes the shared record', async () => {
    const c = setup();
    await registerKey(c, ALICE, KEY_A);
    const del = c.store.cacheDeleteIf.bind(c.store);
    let failures = 2; // the in-request retry fails too
    c.store.cacheDeleteIf = async (scope: string, key: string, value: string) => {
      if (scope === 'integrity' && failures-- > 0) throw new Error('storage unavailable');
      return del(scope, key, value);
    };
    const first = await c.route(adminReq({ userId: ALICE }));
    expect(first.status).toBe(503);
    expect(await first.json()).toEqual({ error: 'erase_failed' });
    expect(await c.store.cacheGet('integrity', `aakey_owner:${KEY_A}`, NOW)).toBe(ALICE);
    // Only the index entry is back; counters, key record and everything else stay erased.
    expect(await c.store.cacheKeys(`user:${ALICE}`, '')).toEqual([`${APP_ATTEST_INDEX_PREFIX}${KEY_A}`]);
    expect(c.store.scopeSize(`user:${ALICE}`)).toBe(1);

    const second = await c.route(adminReq({ userId: ALICE }));
    expect(second.status).toBe(200);
    expect(await c.store.cacheKeys('integrity', 'aakey_owner:')).toEqual([]);
    expect(c.store.scopeSize(`user:${ALICE}`)).toBe(0);
  });
});

describe('admin delete-user: a key registration racing the erasure leaves no ownership record behind', () => {
  const noOwnerFor = async (c: ReturnType<typeof setup>) => {
    expect(await c.store.cacheKeys('integrity', 'aakey_owner:')).toEqual([]);
    expect(await c.store.cacheKeys(`user:${ALICE}`, 'aakey')).toEqual([]);
  };

  it('registration completing just before the scope is erased', async () => {
    const c = setup();
    const erase = c.store.eraseScope.bind(c.store);
    let raced = false;
    c.store.eraseScope = async (scope: string) => {
      if (!raced) {
        raced = true;
        await registerKey(c, ALICE, KEY_A); // lands after any earlier read, before the erase
      }
      return erase(scope);
    };
    await eraseUser(c.admin.store, ALICE);
    expect(raced).toBe(true);
    await noOwnerFor(c);
  });

  for (const point of ['index', 'key record'] as const) {
    it(`erasure landing right after the registration writes its ${point}`, async () => {
      const c = setup();
      const put = c.store.cachePut.bind(c.store);
      let raced = false;
      c.store.cachePut = async <T,>(scope: string, key: string, value: T, expiresAt: number) => {
        await put(scope, key, value, expiresAt);
        const prefix = point === 'index' ? APP_ATTEST_INDEX_PREFIX : 'aakey:';
        if (!raced && scope === `user:${ALICE}` && key.startsWith(prefix)) {
          raced = true;
          await eraseUser(c.admin.store, ALICE);
        }
      };
      const ch = await c.route(apiReq('/v1/integrity/challenge', ALICE, ''));
      const { challenge } = (await ch.json()) as { challenge: string };
      const r = await c.route(apiReq('/v1/integrity/attest', ALICE, JSON.stringify({ keyId: KEY_A, attestation: 'AAAA', challenge })));
      expect(raced).toBe(true);
      // The registration was undone; the app sets up a key again on its next integrity_required.
      expect(r.status).toBe(400);
      await noOwnerFor(c);
    });
  }
});

describe('public routes are unchanged with the admin route enabled', () => {
  it('serves studio, balance and integrity exactly as the public handler alone', async () => {
    const withAdmin = setup();
    const without = setup();
    const requests = () => [
      apiReq('/v1/studio', ALICE, JSON.stringify({ tool: 'improve', script: 'A script.' })),
      apiReq('/v1/balance', ALICE),
      apiReq('/v1/studio', ALICE, JSON.stringify({ tool: 'generate' })),
      apiReq('/v1/nope', ALICE, ''),
      apiReq('/v1/studio', 'bad id', '{}'),
    ];
    const a = requests();
    const b = requests();
    for (let i = 0; i < a.length; i++) {
      const r1 = await withAdmin.route(a[i]!);
      const r2 = await handle(b[i]!, without.deps);
      expect([r1.status, await r1.text()]).toEqual([r2.status, await r2.text()]);
    }
    const ch = await withAdmin.route(apiReq('/v1/integrity/challenge', ALICE, ''));
    expect(ch.status).toBe(200);
  });

  it('a CORS preflight or GET on the admin path gets no CORS grant and reaches no admin logic', async () => {
    const c = setup();
    await useStudio(c, ALICE);
    for (const method of ['OPTIONS', 'GET']) {
      const r = await c.route(
        adminReq(undefined, TOKEN, { method, headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } }),
      );
      expect(r.status).not.toBe(200);
      expect(r.headers.get('access-control-allow-origin')).toBeNull();
      expect(r.headers.get('access-control-allow-headers')).toBeNull();
    }
    expect(await c.store.get(`user:${ALICE}`, MONTH)).toBe(1);
  });

  it('needs no integrity token and no app user id header', async () => {
    const c = setup();
    const r = await c.route(adminReq({ userId: ALICE }));
    expect(r.status).toBe(200);
  });
});
