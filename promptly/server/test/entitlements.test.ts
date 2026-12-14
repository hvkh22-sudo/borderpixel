import { describe, expect, it } from 'vitest';

import { ENTITLEMENT_ID, REVENUECAT_TIMEOUT_MS, fetchEntitlement, type Fetcher } from '../src/entitlements';
import { handle, type Deps } from '../src/handler';
import { MemoryQuotaStore } from '../src/quota';

const USER = '$RCAnonymousID:abcdef0123456789';
const NOW = Date.UTC(2026, 9, 20, 12);

/** Records each call and answers with `respond`; no network is ever touched. */
function fakeFetcher(respond: (url: string, init: RequestInit | undefined) => Promise<Response>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetcher: Fetcher = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetcher, calls };
}

/** Never answers on its own; rejects with the signal's reason once the request is aborted. */
const hangingFetcher = () =>
  fakeFetcher(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return; // without a signal this would hang forever (the bug being guarded)
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
  );

describe('fetchEntitlement (RevenueCat REST call)', () => {
  it('parses a 200 and sends the secret key only to RevenueCat', async () => {
    const body = { subscriber: { entitlements: { [ENTITLEMENT_ID]: { expires_date: '2027-01-01T00:00:00Z', product_identifier: 'promptly_monthly' } } } };
    const f = fakeFetcher(async () => new Response(JSON.stringify(body), { status: 200 }));
    expect(await fetchEntitlement(USER, 'sk_test', NOW, false, { fetcher: f.fetcher })).toEqual({ plan: 'subscription', creditPacks: 0 });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(USER)}`);
    expect(new Headers(f.calls[0]!.init?.headers).get('authorization')).toBe('Bearer sk_test');
    expect(f.calls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('throws on a non-2xx answer', async () => {
    const f = fakeFetcher(async () => new Response('oops', { status: 500 }));
    await expect(fetchEntitlement(USER, 'sk_test', NOW, false, { fetcher: f.fetcher })).rejects.toThrow('revenuecat 500');
  });

  it('throws on a body that is not JSON', async () => {
    const f = fakeFetcher(async () => new Response('<html>', { status: 200 }));
    await expect(fetchEntitlement(USER, 'sk_test', NOW, false, { fetcher: f.fetcher })).rejects.toThrow();
  });

  it('aborts a call that hangs, instead of holding the Worker request', async () => {
    const f = hangingFetcher();
    const started = Date.now();
    await expect(fetchEntitlement(USER, 'sk_test', NOW, false, { fetcher: f.fetcher, timeoutMs: 30 })).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(f.calls).toHaveLength(1);
  });

  it('has a default timeout of a few seconds', () => {
    expect(REVENUECAT_TIMEOUT_MS).toBeGreaterThanOrEqual(2000);
    expect(REVENUECAT_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });
});

describe('/v1/balance with the real RevenueCat call behind a fake fetcher', () => {
  function deps(fetcher: Fetcher, timeoutMs?: number): Deps {
    return {
      store: new MemoryQuotaStore(),
      llm: {
        complete: async () => {
          throw new Error('not called');
        },
      },
      entitlement: (id) => fetchEntitlement(id, 'sk_test', NOW, false, { fetcher, timeoutMs }),
      now: () => NOW,
      config: {
        freePerMonth: 2,
        proPerMonth: 3,
        lifetimeGrant: 2,
        creditPackSize: 10,
        ipPerDay: 100,
        dailyBudgetUsd: 1,
        inputUsdPerMTok: 4,
        outputUsdPerMTok: 20,
        maxOutputTokens: 500,
        freeBudgetShare: 0.5,
      },
      log: () => {},
    };
  }
  const balance = (d: Deps) => handle(new Request('https://ai.example/v1/balance', { headers: { 'x-app-user-id': USER } }), d);

  it('answers 503 when RevenueCat answers 500', async () => {
    const r = await balance(deps(fakeFetcher(async () => new Response('', { status: 500 })).fetcher));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'entitlement_unavailable' });
  });

  it('answers 503 when RevenueCat hangs past the timeout', async () => {
    const f = hangingFetcher();
    const r = await balance(deps(f.fetcher, 30));
    expect(r.status).toBe(503);
    expect(f.calls).toHaveLength(1);
  });

  it('answers 200 with the free plan when RevenueCat answers 200', async () => {
    const r = await balance(deps(fakeFetcher(async () => new Response(JSON.stringify({ subscriber: {} }), { status: 200 })).fetcher));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ plan: 'free', remaining: 2 });
  });
});
