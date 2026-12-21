import { describe, expect, it, vi } from 'vitest';

// Real App Attest attestations need Apple's certificate chain. The key is registered through the real
// /v1/integrity/attest route with only the certificate verification replaced: it reports the fake
// device key below, so later assertions from that device verify for real.
const attested = vi.hoisted(() => ({ publicKeySpki: '' }));
vi.mock('../src/appAttest', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/appAttest')>();
  return {
    ...mod,
    verifyAttestation: async (input: { keyId: string }) => ({
      keyId: input.keyId,
      publicKeySpki: attested.publicKeySpki,
      environment: 'production' as const,
      receipt: new Uint8Array(),
    }),
  };
});

import { sha256, toBase64 } from '../src/bytes';
import { handle, type Deps } from '../src/handler';
import { APP_ATTEST_INDEX_PREFIX, ATTESTED_KEY_RENEW_WITHIN_MS, ATTESTED_KEY_TTL_MS, INTEGRITY_DEFAULTS, clientData } from '../src/integrity';
import { MemoryQuotaStore } from '../src/quota';
import { fakeAppAttestKey } from './fakeDevice';

const DAY_MS = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 9, 20, 12);
const USER = '$RCAnonymousID:abcdef0123456789';
const APP_ID = 'TEAMID1234.app.promptly.test';
const BODY = JSON.stringify({ tool: 'improve', script: 'My script about cats.' });

async function setup() {
  let now = START;
  const store = new MemoryQuotaStore();
  const keyWrites: string[] = [];
  const put = store.cachePut.bind(store);
  store.cachePut = async <T,>(scope: string, key: string, value: T, expiresAt: number) => {
    if (key.startsWith('aakey')) keyWrites.push(`${scope}|${key}`);
    return put(scope, key, value, expiresAt);
  };
  const deps: Deps = {
    store,
    llm: { complete: async () => ({ text: 'ok', inputTokens: 10, outputTokens: 10 }) },
    entitlement: async () => ({ plan: 'free', creditPacks: 0 }),
    now: () => now,
    config: {
      freePerMonth: 10_000,
      proPerMonth: 10_000,
      lifetimeGrant: 10_000,
      creditPackSize: 10,
      ipPerDay: 1000,
      dailyBudgetUsd: 100,
      inputUsdPerMTok: 4,
      outputUsdPerMTok: 20,
      maxOutputTokens: 1000,
      freeBudgetShare: 1,
    },
    log: () => {},
    integrity: {
      config: {
        mode: 'enforce',
        appleAppId: APP_ID,
        allowDevelopmentKeys: false,
        androidPackage: null,
        androidCertDigests: [],
        ...INTEGRITY_DEFAULTS,
      },
    },
  };
  const dev = await fakeAppAttestKey();
  attested.publicKeySpki = dev.publicKeySpki;
  let counter = 0;
  const req = (path: string, body: string, headers: Record<string, string> = {}) =>
    new Request(`https://ai.example${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-app-user-id': USER, 'cf-connecting-ip': '1.2.3.4', ...headers },
      body,
    });
  const challenge = async () => {
    const r = await handle(req('/v1/integrity/challenge', ''), deps);
    expect(r.status).toBe(200);
    return ((await r.json()) as { challenge: string }).challenge;
  };
  return {
    store,
    keyWrites,
    dev,
    /** Moves the injected clock to `day` days after the start. */
    at: (day: number) => (now = START + day * DAY_MS),
    async register() {
      const r = await handle(req('/v1/integrity/attest', JSON.stringify({ keyId: dev.keyId, attestation: 'AAAA', challenge: await challenge() })), deps);
      expect(r.status).toBe(200);
    },
    /** A signed AI request from the attested device; free tier under enforce, so an unverified one is 403. */
    async studio(opts: { corrupt?: boolean } = {}) {
      const nonce = await challenge();
      const assertion = await dev.assert(APP_ID, ++counter, await sha256(clientData(BODY, nonce)), opts);
      const headers = { 'x-integrity-platform': 'ios', 'x-integrity-challenge': nonce, 'x-integrity-key-id': dev.keyId, 'x-integrity-assertion': toBase64(assertion) };
      return handle(req('/v1/studio', BODY, headers), deps);
    },
  };
}

describe('App Attest key lifetime slides with use', () => {
  it('a key used on day 390 still verifies on day 420, with all three records renewed', async () => {
    const c = await setup();
    await c.register();
    c.at(390);
    expect((await c.studio()).status).toBe(200);
    c.at(420);
    const r = await c.studio();
    expect(r.status).toBe(200);
    // Key record, shared ownership record and the per-user index all carry the renewed expiry.
    const renewedUntil = START + 390 * DAY_MS + ATTESTED_KEY_TTL_MS;
    const user = `user:${USER}`;
    expect(await c.store.cacheGet(user, `aakey:${c.dev.keyId}`, renewedUntil - 1)).not.toBeNull();
    expect(await c.store.cacheGet(user, `aakey:${c.dev.keyId}`, renewedUntil)).toBeNull();
    expect(await c.store.cacheGet('integrity', `aakey_owner:${c.dev.keyId}`, renewedUntil - 1)).toBe(USER);
    expect(await c.store.cacheGet('integrity', `aakey_owner:${c.dev.keyId}`, renewedUntil)).toBeNull();
    expect(await c.store.cacheGet(user, `${APP_ATTEST_INDEX_PREFIX}${c.dev.keyId}`, renewedUntil)).not.toBeNull();
  });

  it('a key unused for 400 days still expires', async () => {
    const c = await setup();
    await c.register();
    c.at(10);
    expect((await c.studio()).status).toBe(200);
    c.at(400);
    expect((await c.studio()).status).toBe(403);
    expect(await c.store.cacheGet('integrity', `aakey_owner:${c.dev.keyId}`, START + 400 * DAY_MS)).toBeNull();
  });

  it('a verified assertion far from expiry writes no key record (about one renewal per year)', async () => {
    const c = await setup();
    await c.register();
    expect(c.keyWrites).toHaveLength(3);
    c.at(10);
    expect((await c.studio()).status).toBe(200);
    c.at(400 - ATTESTED_KEY_RENEW_WITHIN_MS / DAY_MS - 1);
    expect((await c.studio()).status).toBe(200);
    expect(c.keyWrites).toHaveLength(3);
    // Inside the renewal window: exactly one renewal (three records), then none again.
    c.at(400 - ATTESTED_KEY_RENEW_WITHIN_MS / DAY_MS + 1);
    expect((await c.studio()).status).toBe(200);
    expect(c.keyWrites).toHaveLength(6);
    expect((await c.studio()).status).toBe(200);
    expect(c.keyWrites).toHaveLength(6);
  });

  it('a failed assertion never renews the key', async () => {
    const c = await setup();
    await c.register();
    c.at(390);
    expect((await c.studio({ corrupt: true })).status).toBe(403);
    expect(c.keyWrites).toHaveLength(3);
  });
});
