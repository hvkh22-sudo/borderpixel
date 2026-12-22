import { beforeEach, describe, expect, it } from 'vitest';

import { buf, fromBase64, sha256, toBase64, toHex, utf8 } from '../src/bytes';
import { handle, type Deps } from '../src/handler';
import {
  INTEGRITY_DEFAULTS,
  clientData,
  decideIntegrity,
  parseIntegrityMode,
  type IntegrityConfig,
  type IntegrityMode,
} from '../src/integrity';
import {
  PLAY_INTEGRITY_TIMEOUT_MS,
  decodeIntegrityToken,
  evaluatePlayVerdict,
  resetGoogleTokenCache,
  signServiceAccountJwt,
  type PlayIntegrityPayload,
} from '../src/playIntegrity';
import { MemoryQuotaStore } from '../src/quota';
import type { Entitlement } from '../src/types';
import { fakeAppAttestKey } from './fakeDevice';
import verdictFixture from './fixtures/play-verdict-ok.json';

const NOW = Date.UTC(2026, 9, 20, 12);
const USER = '$RCAnonymousID:abcdef0123456789';
const APP_ID = 'TEAMID1234.app.promptly.test';
const PKG = 'app.promptly.test';
const CERT = '6a6a1474b5cbbb2b1aa57e0bc3';
const FREE: Entitlement = { plan: 'free', creditPacks: 0 };
const PRO: Entitlement = { plan: 'subscription', creditPacks: 0 };

function setup(opts: { mode?: IntegrityMode; ent?: Entitlement; play?: (token: string) => PlayIntegrityPayload; allowDevelopmentKeys?: boolean } = {}) {
  const logs: Record<string, string | number>[] = [];
  let now = NOW;
  const config: IntegrityConfig = {
    mode: opts.mode ?? 'report',
    appleAppId: APP_ID,
    allowDevelopmentKeys: opts.allowDevelopmentKeys ?? false,
    androidPackage: PKG,
    androidCertDigests: [CERT],
    ...INTEGRITY_DEFAULTS,
    unverifiedPaidPerDay: 2,
  };
  const store = new MemoryQuotaStore();
  const deps: Deps = {
    store,
    llm: { complete: async () => ({ text: 'ok', inputTokens: 10, outputTokens: 10 }) },
    entitlement: async () => opts.ent ?? FREE,
    now: () => now,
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
      config,
      decodePlayToken: opts.play ? async (t) => opts.play!(t) : undefined,
    },
  };
  return { deps, logs, store, advance: (ms: number) => (now += ms) };
}

const post = (path: string, body: string, headers: Record<string, string> = {}, user = USER) =>
  new Request(`https://ai.example${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-app-user-id': user, 'cf-connecting-ip': '1.2.3.4', ...headers },
    body,
  });

const BODY = JSON.stringify({ tool: 'improve', script: 'My script about cats.' });

async function challenge(deps: Deps, user = USER): Promise<string> {
  const r = await handle(post('/v1/integrity/challenge', '', {}, user), deps);
  expect(r.status).toBe(200);
  const b = (await r.json()) as { challenge: string; expiresAt: number };
  expect(b.expiresAt).toBe(deps.now() + INTEGRITY_DEFAULTS.challengeTtlMs);
  return b.challenge;
}

/** Simulates an attested iOS install: registers the fake key the way /v1/integrity/attest stores it. */
async function iosDevice(ctx: ReturnType<typeof setup>, environment: 'production' | 'development' = 'production') {
  const dev = await fakeAppAttestKey();
  await ctx.store.cachePut(`user:${USER}`, `aakey:${dev.keyId}`, { publicKeySpki: dev.publicKeySpki, environment }, NOW + 1e10);
  let counter = 0;
  return {
    dev,
    async headers(body: string, nonce: string, opts: { counter?: number } = {}) {
      counter = opts.counter ?? counter + 1;
      const assertion = await dev.assert(APP_ID, counter, await sha256(clientData(body, nonce)));
      return { 'x-integrity-platform': 'ios', 'x-integrity-challenge': nonce, 'x-integrity-key-id': dev.keyId, 'x-integrity-assertion': toBase64(assertion) };
    },
  };
}

const lastIntegrityLog = (logs: Record<string, string | number>[]) => logs.filter((l) => l.event === 'integrity').at(-1);

describe('integrity mode parsing', () => {
  it('defaults to report', () => {
    expect(parseIntegrityMode(undefined)).toBe('report');
    expect(parseIntegrityMode('')).toBe('report');
    expect(parseIntegrityMode('report')).toBe('report');
    expect(parseIntegrityMode('off')).toBe('off');
    expect(parseIntegrityMode('enforce')).toBe('enforce');
    // Case and spaces are ignored; an unknown value (typo) fails safe to enforce, never to report.
    expect(parseIntegrityMode(' Enforce ')).toBe('enforce');
    expect(parseIntegrityMode('OFF')).toBe('off');
    expect(parseIntegrityMode('enforced')).toBe('enforce');
    expect(parseIntegrityMode('bogus')).toBe('enforce');
  });
});

describe('challenges', () => {
  it('are single use (replay rejected)', async () => {
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx);
    const nonce = await challenge(ctx.deps);
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, nonce)), ctx.deps)).status).toBe(200);
    const replay = await handle(post('/v1/studio', BODY, await ios.headers(BODY, nonce)), ctx.deps);
    expect(replay.status).toBe(403);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ status: 'failed', reason: 'challenge_invalid' });
  });

  it('expire after the TTL', async () => {
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx);
    const nonce = await challenge(ctx.deps);
    ctx.advance(INTEGRITY_DEFAULTS.challengeTtlMs + 1);
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, nonce)), ctx.deps)).status).toBe(403);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ reason: 'challenge_invalid' });
  });

  it('are bound to the user they were issued to', async () => {
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx);
    const nonce = await challenge(ctx.deps, '$RCAnonymousID:someoneelse0000');
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, nonce)), ctx.deps)).status).toBe(403);
  });

  it('are rate limited per user per day', async () => {
    const ctx = setup();
    ctx.deps.integrity!.config.challengesPerDay = 2;
    await challenge(ctx.deps);
    await challenge(ctx.deps);
    expect((await handle(post('/v1/integrity/challenge', ''), ctx.deps)).status).toBe(429);
  });

  it('endpoints are disabled in off mode', async () => {
    const ctx = setup({ mode: 'off' });
    expect((await handle(post('/v1/integrity/challenge', ''), ctx.deps)).status).toBe(404);
  });
});

describe('per-IP integrity cap (shared address)', () => {
  const IP_SCOPE = 'ip:1.2.3.4';
  const DAY = '2026-10-20';
  const SUB = '$RCAnonymousID:subscriber000000';
  const freeId = (i: number) => `$RCAnonymousID:free${String(i).padStart(12, '0')}`;
  /** ipPerDay 1 → 5 per-IP integrity units a day. */
  const smallIpBudget = (ctx: ReturnType<typeof setup>) => {
    ctx.deps.config.ipPerDay = 1;
  };
  const cacheEntitlement = (ctx: ReturnType<typeof setup>, user: string, e: Entitlement) =>
    ctx.store.cachePut(`user:${user}`, 'entitlement', { ...e, fetchedAt: NOW }, NOW + 10 * 60 * 1000);

  it('lets a subscriber with a cached paying entitlement get challenges after free ids spent the address budget', async () => {
    const ctx = setup({ mode: 'enforce' });
    smallIpBudget(ctx);
    // No RevenueCat lookup happens on this path: only the cached entitlement is read.
    ctx.deps.entitlement = async () => {
      throw new Error('no lookup expected');
    };
    for (let i = 0; i < 5; i++) await challenge(ctx.deps, freeId(i));
    expect((await handle(post('/v1/integrity/challenge', '', {}, freeId(5)), ctx.deps)).status).toBe(429);

    await cacheEntitlement(ctx, SUB, PRO);
    await challenge(ctx.deps, SUB);
    await challenge(ctx.deps, SUB);
    await cacheEntitlement(ctx, '$RCAnonymousID:lifetime00000000', { plan: 'lifetime', creditPacks: 0 });
    await challenge(ctx.deps, '$RCAnonymousID:lifetime00000000');
    // The subscriber's challenges spent no per-IP unit.
    expect(await ctx.store.get(IP_SCOPE, `i:${DAY}`)).toBe(5);
  });

  it('spends no per-IP unit on a challenge refused by the per-user cap', async () => {
    const ctx = setup({ mode: 'enforce' });
    smallIpBudget(ctx);
    ctx.deps.integrity!.config.challengesPerDay = 2;
    await challenge(ctx.deps);
    await challenge(ctx.deps);
    // One id looping past its own cap must not use up the address's budget.
    for (let i = 0; i < 20; i++) {
      const r = await handle(post('/v1/integrity/challenge', ''), ctx.deps);
      expect(r.status).toBe(429);
      expect(await r.json()).toEqual({ error: 'rate_limited' });
    }
    expect(await ctx.store.get(IP_SCOPE, `i:${DAY}`)).toBe(2);
    await challenge(ctx.deps, freeId(1));
  });

  it('gives the per-user unit back when the per-IP cap refuses', async () => {
    const ctx = setup({ mode: 'enforce' });
    smallIpBudget(ctx);
    for (let i = 0; i < 5; i++) await challenge(ctx.deps, freeId(i));
    expect((await handle(post('/v1/integrity/challenge', ''), ctx.deps)).status).toBe(429);
    expect(await ctx.store.get(`user:${USER}`, `chal_issued:${DAY}`)).toBe(0);
  });

  it('still caps free and unknown ids per address', async () => {
    const ctx = setup({ mode: 'enforce', ent: PRO });
    smallIpBudget(ctx);
    // A cached free entitlement, and ids with no cached entitlement (unknown: even if RevenueCat
    // would say paying, nothing is looked up here), all share the address budget.
    await cacheEntitlement(ctx, freeId(0), FREE);
    await challenge(ctx.deps, freeId(0));
    for (let i = 1; i < 5; i++) await challenge(ctx.deps, freeId(i));
    const refusedFree = await handle(post('/v1/integrity/challenge', '', {}, freeId(0)), ctx.deps);
    expect(refusedFree.status).toBe(429);
    expect(await refusedFree.json()).toEqual({ error: 'rate_limited' });
    expect((await handle(post('/v1/integrity/challenge', '', {}, freeId(9)), ctx.deps)).status).toBe(429);
    // Attestation is capped on the same budget.
    const attest = await handle(post('/v1/integrity/attest', JSON.stringify({ keyId: 'k', attestation: 'a', challenge: 'c' }), {}, freeId(9)), ctx.deps);
    expect(attest.status).toBe(429);
    expect(await attest.json()).toEqual({ error: 'rate_limited' });
  });

  it('does not cap attestation for a cached paying entitlement', async () => {
    const ctx = setup({ mode: 'enforce' });
    smallIpBudget(ctx);
    for (let i = 0; i < 5; i++) await challenge(ctx.deps, freeId(i));
    await cacheEntitlement(ctx, SUB, PRO);
    const attest = await handle(post('/v1/integrity/attest', JSON.stringify({ keyId: 'k', attestation: 'a', challenge: 'c' }), {}, SUB), ctx.deps);
    // Past the address cap: the attestation itself is checked (and fails on this bogus input).
    expect(attest.status).toBe(400);
    expect(await attest.json()).toEqual({ error: 'attestation_failed' });
  });
});

describe('iOS App Attest requests', () => {
  it('verifies an assertion over SHA256(body + challenge) and advances the counter', async () => {
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx);
    const r = await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps))), ctx.deps);
    expect(r.status).toBe(200);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ status: 'verified', platform: 'ios', decision: 'allow' });
    expect(await ctx.store.get(`user:${USER}`, `aactr:${ios.dev.keyId}`)).toBe(1);
  });

  it('rejects a non-increasing counter even with a fresh challenge', async () => {
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx);
    await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps), { counter: 7 })), ctx.deps);
    const r = await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps), { counter: 7 })), ctx.deps);
    expect(r.status).toBe(403);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ reason: 'counter_not_increasing' });
  });

  it('rejects an assertion made for a different body', async () => {
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx);
    const headers = await ios.headers('{"tool":"generate","topic":"x"}', await challenge(ctx.deps));
    expect((await handle(post('/v1/studio', BODY, headers), ctx.deps)).status).toBe(403);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ reason: 'bad_signature' });
  });

  it('rejects development keys once development keys are no longer allowed', async () => {
    // Registered while allowDevelopmentKeys was on; the flag has since been turned off.
    const ctx = setup({ mode: 'enforce' });
    const ios = await iosDevice(ctx, 'development');
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps))), ctx.deps)).status).toBe(403);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ reason: 'development_key_rejected' });

    const allowed = setup({ mode: 'enforce', allowDevelopmentKeys: true });
    const devIos = await iosDevice(allowed, 'development');
    expect((await handle(post('/v1/studio', BODY, await devIos.headers(BODY, await challenge(allowed.deps))), allowed.deps)).status).toBe(200);
  });

  it('rejects keys that were never attested', async () => {
    const ctx = setup({ mode: 'enforce' });
    const stranger = await fakeAppAttestKey();
    const nonce = await challenge(ctx.deps);
    const assertion = await stranger.assert(APP_ID, 1, await sha256(clientData(BODY, nonce)));
    const headers = { 'x-integrity-platform': 'ios', 'x-integrity-challenge': nonce, 'x-integrity-key-id': stranger.keyId, 'x-integrity-assertion': toBase64(assertion) };
    expect((await handle(post('/v1/studio', BODY, headers), ctx.deps)).status).toBe(403);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ reason: 'key_not_attested' });
  });

  it('attest endpoint consumes the challenge and rejects invalid attestations', async () => {
    const ctx = setup();
    const dev = await fakeAppAttestKey();
    const nonce = await challenge(ctx.deps);
    const body = JSON.stringify({ keyId: dev.keyId, attestation: toBase64(new Uint8Array([0xa0])), challenge: nonce });
    expect((await handle(post('/v1/integrity/attest', body), ctx.deps)).status).toBe(400);
    expect(ctx.logs.at(-1)).toMatchObject({ event: 'integrity_attest', status: 'failed', reason: 'format' });
    expect((await handle(post('/v1/integrity/attest', body), ctx.deps)).status).toBe(400);
    expect(ctx.logs.at(-1)).toMatchObject({ reason: 'challenge_invalid' });
  });
});

describe('Android Play Integrity requests', () => {
  const verdictFor = (body: string, nonce: string, patch: (p: PlayIntegrityPayload) => void = () => {}) =>
    sha256(clientData(body, nonce)).then((h) => {
      const p = structuredClone(verdictFixture) as PlayIntegrityPayload;
      p.requestDetails!.requestHash = toHex(h);
      patch(p);
      return p;
    });

  async function androidRequest(patch?: (p: PlayIntegrityPayload) => void) {
    let payload: PlayIntegrityPayload | null = null;
    const ctx = setup({ mode: 'enforce', play: () => payload! });
    const nonce = await challenge(ctx.deps);
    payload = await verdictFor(BODY, nonce, patch);
    const headers = { 'x-integrity-platform': 'android', 'x-integrity-challenge': nonce, 'x-integrity-token': 'opaque-token-from-play-0123' };
    const r = await handle(post('/v1/studio', BODY, headers), ctx.deps);
    return { status: r.status, log: lastIntegrityLog(ctx.logs) };
  }

  it('accepts a PLAY_RECOGNIZED app on a device meeting device integrity', async () => {
    expect(await androidRequest()).toMatchObject({ status: 200, log: { status: 'verified', platform: 'android' } });
  });

  it('rejects bad verdicts (enforce, free tier)', async () => {
    expect((await androidRequest((p) => (p.deviceIntegrity = {}))).log).toMatchObject({ reason: 'device_integrity' });
    expect((await androidRequest((p) => (p.appIntegrity!.appRecognitionVerdict = 'UNRECOGNIZED_VERSION'))).log).toMatchObject({
      reason: 'app_unrecognized_version',
    });
    expect((await androidRequest((p) => (p.requestDetails!.requestHash = 'x'))).status).toBe(403);
  });
});

describe('Play verdict evaluation (fixture)', () => {
  const exp = { packageName: PKG, certDigests: [CERT], requestHash: 'REPLACED_IN_TEST', now: NOW, maxAgeMs: 300_000 };
  const v = () => structuredClone(verdictFixture) as PlayIntegrityPayload;

  it('passes the fixture and names each failure', () => {
    expect(evaluatePlayVerdict(v(), exp)).toBeNull();
    const cases: [(p: PlayIntegrityPayload) => void, string][] = [
      [(p) => (p.requestDetails!.requestPackageName = 'evil'), 'request_package_mismatch'],
      [(p) => (p.requestDetails!.timestampMillis = String(NOW - 600_000)), 'stale_token'],
      [(p) => (p.appIntegrity!.appRecognitionVerdict = 'UNEVALUATED'), 'app_unevaluated'],
      [(p) => (p.appIntegrity!.packageName = 'evil'), 'package_mismatch'],
      [(p) => (p.appIntegrity!.certificateSha256Digest = ['other']), 'cert_digest_mismatch'],
      [(p) => (p.deviceIntegrity!.deviceRecognitionVerdict = ['MEETS_BASIC_INTEGRITY']), 'device_integrity'],
      [(p) => delete p.requestDetails, 'request_details_missing'],
    ];
    for (const [patch, reason] of cases) {
      const p = v();
      patch(p);
      expect(evaluatePlayVerdict(p, exp)).toBe(reason);
    }
    expect(evaluatePlayVerdict(v(), { ...exp, certDigests: [] })).toBe('cert_digest_not_configured');
  });
});

describe('enforcement policy', () => {
  it('report mode verifies and logs but never blocks', async () => {
    const ctx = setup({ mode: 'report' });
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(200);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ status: 'missing', decision: 'allow' });
    const bad = { 'x-integrity-platform': 'ios', 'x-integrity-challenge': 'nope' };
    expect((await handle(post('/v1/studio', BODY, bad), ctx.deps)).status).toBe(200);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ status: 'failed', reason: 'challenge_invalid', decision: 'allow' });
  });

  it('off mode skips verification entirely', async () => {
    const ctx = setup({ mode: 'off' });
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(200);
    expect(lastIntegrityLog(ctx.logs)).toBeUndefined();
  });

  it('enforce blocks unverified free requests before charging quota', async () => {
    const ctx = setup({ mode: 'enforce' });
    const r = await handle(post('/v1/studio', BODY), ctx.deps);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'integrity_required' });
    expect(await ctx.store.get(`user:${USER}`, 'm:2026-10')).toBe(0);
    // Nothing was sent, so the shared per-IP daily unit is given back too.
    expect(await ctx.store.get('ip:1.2.3.4', 'd:2026-10-20')).toBe(0);
  });

  it('header-less requests blocked by enforce do not lock out a verified free user on the same address', async () => {
    const ctx = setup({ mode: 'enforce' });
    ctx.deps.config.ipPerDay = 40;
    for (let i = 0; i < 41; i++) {
      const id = `$RCAnonymousID:nohdr${String(i).padStart(11, '0')}`;
      expect((await handle(post('/v1/studio', BODY, {}, id), ctx.deps)).status).toBe(403);
    }
    const ios = await iosDevice(ctx);
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps))), ctx.deps)).status).toBe(200);
  });

  it('a quota refusal gives back the per-IP daily unit (free) and the unverified-paid daily unit (paid)', async () => {
    const free = setup({ mode: 'report' });
    free.deps.config.freePerMonth = 1;
    expect((await handle(post('/v1/studio', BODY), free.deps)).status).toBe(200);
    expect(await free.store.get('ip:1.2.3.4', 'd:2026-10-20')).toBe(1);
    const r = await handle(post('/v1/studio', BODY), free.deps);
    expect(r.status).toBe(402);
    expect(await r.json()).toEqual({ error: 'quota_exceeded', remaining: 0 });
    expect(await free.store.get('ip:1.2.3.4', 'd:2026-10-20')).toBe(1);

    const paid = setup({ mode: 'enforce', ent: PRO });
    paid.deps.config.proPerMonth = 1;
    expect((await handle(post('/v1/studio', BODY), paid.deps)).status).toBe(200);
    expect(await paid.store.get(`user:${USER}`, 'unverified:2026-10-20')).toBe(1);
    expect((await handle(post('/v1/studio', BODY), paid.deps)).status).toBe(402);
    expect(await paid.store.get(`user:${USER}`, 'unverified:2026-10-20')).toBe(1);
  });

  it('enforce never hard-blocks paying users: unverified requests are capped per day instead', async () => {
    const ctx = setup({ mode: 'enforce', ent: PRO });
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(200);
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(200);
    expect(lastIntegrityLog(ctx.logs)).toMatchObject({ status: 'missing', decision: 'limit', plan: 'subscription' });
    const capped = await handle(post('/v1/studio', BODY), ctx.deps);
    expect(capped.status).toBe(429);
    // A daily cap, not a short burst limit: the app tells the user it resets tomorrow.
    expect(await capped.json()).toEqual({ error: 'daily_limit' });
    // A verified request from the same paying user is not subject to the cap.
    const ios = await iosDevice(ctx);
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps))), ctx.deps)).status).toBe(200);
  });

  it('a budget refusal gives back the unverified-paid daily unit it consumed', async () => {
    const ctx = setup({ mode: 'enforce', ent: PRO });
    // The budget fills between the up-front check and the reservation (a concurrent request).
    const realReserve = ctx.store.reserve.bind(ctx.store);
    let full = true;
    ctx.store.reserve = async (scope, key, amount, limit) => (full ? false : realReserve(scope, key, amount, limit));
    const r = await handle(post('/v1/studio', BODY), ctx.deps);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'busy_today' });
    expect(await ctx.store.get(`user:${USER}`, 'unverified:2026-10-20')).toBe(0);
    expect(await ctx.store.get(`user:${USER}`, 'm:2026-10')).toBe(0);
    // Both of the day's unverified requests are still available once there is room again.
    full = false;
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(200);
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(200);
    expect((await handle(post('/v1/studio', BODY), ctx.deps)).status).toBe(429);
  });

  it('with PAID_REQUIRES_INTEGRITY, a copied paid user id spends nothing and reads no balance', async () => {
    const ctx = setup({ mode: 'enforce', ent: PRO });
    ctx.deps.integrity!.config.paidRequiresIntegrity = true;
    const r = await handle(post('/v1/studio', BODY), ctx.deps);
    expect(r.status).toBe(403);
    expect(await ctx.store.get(`user:${USER}`, 'm:2026-10')).toBe(0);
    const balance = await handle(
      new Request('https://ai.example/v1/balance', { headers: { 'x-app-user-id': USER, 'cf-connecting-ip': '1.2.3.4' } }),
      ctx.deps,
    );
    expect(balance.status).toBe(403);
    // The owner's verified device still works, for requests and for the balance.
    const ios = await iosDevice(ctx);
    expect((await handle(post('/v1/studio', BODY, await ios.headers(BODY, await challenge(ctx.deps))), ctx.deps)).status).toBe(200);
    const signed = await ios.headers('', await challenge(ctx.deps));
    const ok = await handle(
      new Request('https://ai.example/v1/balance', { headers: { 'x-app-user-id': USER, 'cf-connecting-ip': '1.2.3.4', ...signed } }),
      ctx.deps,
    );
    expect(ok.status).toBe(200);
  });

  it('decision table', () => {
    const failed = { status: 'failed', platform: 'ios', reason: 'x' } as const;
    const ok = { status: 'verified', platform: 'ios' } as const;
    expect(decideIntegrity('report', failed, FREE)).toBe('allow');
    expect(decideIntegrity('enforce', ok, FREE)).toBe('allow');
    expect(decideIntegrity('enforce', failed, FREE)).toBe('block');
    expect(decideIntegrity('enforce', { status: 'missing' }, FREE)).toBe('block');
    expect(decideIntegrity('enforce', failed, PRO)).toBe('limit');
    expect(decideIntegrity('enforce', failed, { plan: 'lifetime', creditPacks: 0 })).toBe('limit');
    expect(decideIntegrity('enforce', failed, { plan: 'free', creditPacks: 1 })).toBe('limit');
    expect(decideIntegrity('enforce', failed, PRO, true)).toBe('block');
    expect(decideIntegrity('report', failed, PRO, true)).toBe('allow');
  });
});

describe('Google service-account auth (RS256 via WebCrypto)', () => {
  beforeEach(() => resetGoogleTokenCache());

  async function fakeServiceAccount() {
    const pair = (await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const pkcs8 = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
    const pem = `-----BEGIN PRIVATE KEY-----\n${toBase64(pkcs8).replace(/(.{64})/g, '$1\n')}\n-----END PRIVATE KEY-----\n`;
    return { sa: { client_email: 'svc@proj.iam.gserviceaccount.com', private_key: pem }, publicKey: pair.publicKey };
  }

  it('signs a verifiable JWT with the playintegrity scope', async () => {
    const { sa, publicKey } = await fakeServiceAccount();
    const jwt = await signServiceAccountJwt(sa, 'https://www.googleapis.com/auth/playintegrity', NOW);
    const [h, c, s] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(fromBase64(h)))).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = JSON.parse(new TextDecoder().decode(fromBase64(c)));
    expect(claims).toMatchObject({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/playintegrity', aud: 'https://oauth2.googleapis.com/token' });
    expect(claims.exp - claims.iat).toBe(3600);
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, buf(fromBase64(s)), buf(utf8(`${h}.${c}`)))).toBe(true);
  });

  it('exchanges the JWT and calls decodeIntegrityToken (token cached)', async () => {
    const { sa } = await fakeServiceAccount();
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('oauth2')) return Response.json({ access_token: 'ya29.test', expires_in: 3600 });
      return Response.json({ tokenPayloadExternal: verdictFixture });
    };
    const p = await decodeIntegrityToken('tok', PKG, sa, NOW, fetcher);
    await decodeIntegrityToken('tok2', PKG, sa, NOW + 1000, fetcher);
    expect(p.appIntegrity?.appRecognitionVerdict).toBe('PLAY_RECOGNIZED');
    expect(calls.map((c) => c.url)).toEqual([
      'https://oauth2.googleapis.com/token',
      `https://playintegrity.googleapis.com/v1/${PKG}:decodeIntegrityToken`,
      `https://playintegrity.googleapis.com/v1/${PKG}:decodeIntegrityToken`,
    ]);
    expect(String(calls[0]!.init.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    expect(calls[1]!.init.headers).toMatchObject({ authorization: 'Bearer ya29.test' });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ integrity_token: 'tok' });
  });

  /** Never answers; only the abort signal (if any) ends the call. */
  function hangingAfter(answered: (url: string) => Response | null) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const res = answered(url);
      if (res) return Promise.resolve(res);
      return new Promise<Response>((_resolve, reject) => {
        const signal = init.signal;
        if (!signal) return; // without a signal this would hang forever (the bug being guarded)
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    };
    return { calls, fetcher };
  }

  it('aborts a hanging Google token exchange instead of holding the request', async () => {
    const { sa } = await fakeServiceAccount();
    const f = hangingAfter(() => null);
    const started = Date.now();
    await expect(decodeIntegrityToken('tok', PKG, sa, NOW, f.fetcher, 30)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('aborts a hanging decodeIntegrityToken call instead of holding the request', async () => {
    const { sa } = await fakeServiceAccount();
    const f = hangingAfter((url) => (url.includes('oauth2') ? Response.json({ access_token: 'ya29.test', expires_in: 3600 }) : null));
    const started = Date.now();
    await expect(decodeIntegrityToken('tok', PKG, sa, NOW, f.fetcher, 30)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(f.calls.map((c) => c.url)).toEqual(['https://oauth2.googleapis.com/token', `https://playintegrity.googleapis.com/v1/${PKG}:decodeIntegrityToken`]);
    expect(f.calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(f.calls[1]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('has a default Google timeout of a few seconds', () => {
    expect(PLAY_INTEGRITY_TIMEOUT_MS).toBeGreaterThanOrEqual(2000);
    expect(PLAY_INTEGRITY_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });
});
