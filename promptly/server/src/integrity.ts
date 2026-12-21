/**
 * Device integrity: binds AI requests to genuine installs (App Attest on iOS,
 * Play Integrity on Android). Runtime-independent and unit-tested; see
 * docs/architecture/ai-proxy.md ("Device integrity") for protocol and policy.
 */
import { AppAttestError, verifyAssertion, verifyAttestation } from './appAttest';
import { fromBase64, sha256, toBase64Url, toHex, utf8 } from './bytes';
import { evaluatePlayVerdict, type PlayIntegrityPayload } from './playIntegrity';
import type { QuotaStore } from './quota';
import type { Entitlement } from './types';

export type IntegrityMode = 'off' | 'report' | 'enforce';

export interface IntegrityConfig {
  mode: IntegrityMode;
  /** `<APPLE_TEAM_ID>.<IOS_BUNDLE_ID>`; null when not configured (iOS checks then fail). */
  appleAppId: string | null;
  /** Accept App Attest keys from the development environment (dev/ad-hoc builds). */
  allowDevelopmentKeys: boolean;
  androidPackage: string | null;
  /** Allowed app signing-cert SHA-256 digests (base64url, as in the Play verdict). */
  androidCertDigests: string[];
  challengeTtlMs: number;
  challengesPerDay: number;
  /** Paying users whose integrity fails under `enforce` are limited to this many requests/day. */
  unverifiedPaidPerDay: number;
  /**
   * Under `enforce`, paid quota and the balance need a verified device too (no unverified allowance).
   * Closes spending or reading another user's paid quota with a copied user id; the cost is that a
   * paying user on a device that cannot pass App Attest / Play Integrity loses AI. Off by default:
   * a product decision (PAID_REQUIRES_INTEGRITY=true).
   */
  paidRequiresIntegrity?: boolean;
}

export interface IntegrityDeps {
  config: IntegrityConfig;
  /** Decrypts a Play Integrity token via Google. Absent → Android checks fail with `not_configured`. */
  decodePlayToken?: (token: string, packageName: string) => Promise<PlayIntegrityPayload>;
  /** Test hook: alternative trust anchor for App Attest. */
  appAttestRootCa?: Uint8Array;
}

export const INTEGRITY_DEFAULTS = {
  challengeTtlMs: 5 * 60 * 1000,
  // One per signed AI request (and per attestation). Above a heavy creator's daily use, far below the
  // old 300, so a stolen user ID exhausts it only with a matching number of requests.
  challengesPerDay: 60,
  unverifiedPaidPerDay: 30,
} as const;

export const ATTESTED_KEY_TTL_MS = 400 * 24 * 60 * 60 * 1000;
/**
 * The key's lifetime slides with use: a verified assertion within this long of the key's expiry writes
 * its records again with a fresh ATTESTED_KEY_TTL_MS, so an active key is renewed about once a year
 * and a key unused for ATTESTED_KEY_TTL_MS still expires.
 */
export const ATTESTED_KEY_RENEW_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;
const NONCE_RE = /^[A-Za-z0-9_-]{43}$/;
const KEY_ID_RE = /^[A-Za-z0-9+/]{43}=$/;

/**
 * INTEGRITY_MODE from the environment. Unset or empty means the documented default, `report`.
 * Case and surrounding spaces are ignored. Any other unknown value (a typo such as "enforced")
 * fails safe to `enforce`: a typo must never silently leave protection off.
 */
export function parseIntegrityMode(v: string | undefined): IntegrityMode {
  const m = (v ?? '').trim().toLowerCase();
  if (m === '' || m === 'report') return 'report';
  if (m === 'off') return 'off';
  return 'enforce';
}

export interface Ctx {
  store: QuotaStore;
  now: () => number;
  integrity: IntegrityDeps;
}

const userScope = (userId: string) => `user:${userId}`;

/** Shared scope holding App Attest key ownership (`aakey_owner:<keyId>` → user id). */
const INTEGRITY_SCOPE = 'integrity';
const ownerKey = (keyId: string) => `aakey_owner:${keyId}`;
/**
 * Per-user index (cache entries `aakey_idx:<keyId>` in the user's own scope) of the key ids whose
 * ownership record names this user, so a deletion request can find them: the shared records are keyed
 * by key id, not by user id. Each entry expires with its binding plus a grace period, so the cache
 * pruner removes it, but only after the shared record it points to has expired and had time to be pruned.
 */
export const APP_ATTEST_INDEX_PREFIX = 'aakey_idx:';
export const APP_ATTEST_INDEX_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
const indexKey = (keyId: string) => `${APP_ATTEST_INDEX_PREFIX}${keyId}`;

/**
 * Issues a single-use, short-lived server nonce scoped to the user (stored in the Durable Object).
 * `beforeIssue` runs only after the per-user daily cap allowed the request (the caller's per-address
 * cap), so a request the user's own cap refuses spends nothing else; when it refuses, the per-user
 * unit is given back.
 */
export async function issueChallenge(
  ctx: Ctx,
  userId: string,
  day: string,
  opts: { beforeIssue?: () => Promise<boolean> } = {},
): Promise<{ challenge: string; expiresAt: number } | null> {
  const rate = await ctx.store.consume(userScope(userId), `chal_issued:${day}`, ctx.integrity.config.challengesPerDay);
  if (!rate.allowed) return null;
  if (opts.beforeIssue && !(await opts.beforeIssue())) {
    await ctx.store.refund(userScope(userId), `chal_issued:${day}`).catch(() => {});
    return null;
  }
  const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = ctx.now() + ctx.integrity.config.challengeTtlMs;
  await ctx.store.cachePut(userScope(userId), `chal:${challenge}`, 1, expiresAt);
  return { challenge, expiresAt };
}

/** Atomically consumes a challenge: false if unknown, expired, already used, or issued to another user. */
export async function consumeChallenge(ctx: Ctx, userId: string, challenge: string): Promise<boolean> {
  if (!NONCE_RE.test(challenge)) return false;
  return (await ctx.store.cacheTake(userScope(userId), `chal:${challenge}`, ctx.now())) !== null;
}

interface StoredKey {
  publicKeySpki: string;
  environment: 'production' | 'development';
  /** When the key's records expire. Absent on records written before renewal existed (renewed on next use). */
  expiresAt?: number;
}

/**
 * Writes a key's three records (per-user index, shared ownership record, key record) with a fresh
 * expiry. Returns false, having undone the shared and key records, when a deletion request erased the
 * user's scope meanwhile.
 */
async function writeAttestedKey(ctx: Ctx, userId: string, keyId: string, key: Pick<StoredKey, 'publicKeySpki' | 'environment'>): Promise<boolean> {
  const expiresAt = ctx.now() + ATTESTED_KEY_TTL_MS;
  const scope = userScope(userId);
  // Index first: a failure between the two writes must never leave a binding erasure cannot find.
  await ctx.store.cachePut(scope, indexKey(keyId), 1, expiresAt + APP_ATTEST_INDEX_GRACE_MS);
  await ctx.store.cachePut(INTEGRITY_SCOPE, ownerKey(keyId), userId, expiresAt);
  const stored: StoredKey = { publicKeySpki: key.publicKeySpki, environment: key.environment, expiresAt };
  await ctx.store.cachePut(scope, `aakey:${keyId}`, stored, expiresAt);
  // A deletion request may have erased the user's scope after the index write. Erasure removes the
  // shared records it finds in the erased scope, but one written after that would be orphaned:
  // the index is gone, so undo the write (the app sets up a key again when asked to).
  if ((await ctx.store.cacheGet(scope, indexKey(keyId), ctx.now())) === null) {
    await ctx.store.cacheDeleteIf(INTEGRITY_SCOPE, ownerKey(keyId), userId);
    await ctx.store.cacheTake(scope, `aakey:${keyId}`, ctx.now());
    return false;
  }
  return true;
}

/** After a verified assertion: renews the key's records when it is close to expiry (about once a year). */
async function renewAttestedKeyIfDue(ctx: Ctx, userId: string, keyId: string, stored: StoredKey): Promise<void> {
  if (stored.expiresAt !== undefined && stored.expiresAt - ctx.now() >= ATTESTED_KEY_RENEW_WITHIN_MS) return;
  try {
    // Never take over a binding that names someone else.
    const owner = await ctx.store.cacheGet<string>(INTEGRITY_SCOPE, ownerKey(keyId), ctx.now());
    if (owner && owner !== userId) return;
    await writeAttestedKey(ctx, userId, keyId, stored);
  } catch {
    // The request is verified either way; the next verified assertion retries the renewal.
  }
}

export type AttestResult = { ok: true } | { ok: false; reason: string };

/** One-time iOS key registration. The app calls attestKey(keyId, challenge); clientDataHash = SHA256(challenge). */
export async function registerAppAttestKey(
  ctx: Ctx,
  userId: string,
  input: { keyId: string; attestation: string; challenge: string },
): Promise<AttestResult> {
  const cfg = ctx.integrity.config;
  if (!cfg.appleAppId) return { ok: false, reason: 'not_configured' };
  if (!KEY_ID_RE.test(input.keyId)) return { ok: false, reason: 'key_id' };
  if (!(await consumeChallenge(ctx, userId, input.challenge))) return { ok: false, reason: 'challenge_invalid' };
  let attestation: Uint8Array;
  try {
    attestation = fromBase64(input.attestation);
  } catch {
    return { ok: false, reason: 'attestation_encoding' };
  }
  try {
    const key = await verifyAttestation({
      attestation,
      keyId: input.keyId,
      clientDataHash: await sha256(input.challenge),
      appId: cfg.appleAppId,
      allowDevelopment: cfg.allowDevelopmentKeys,
      now: ctx.now(),
      rootCaDer: ctx.integrity.appAttestRootCa,
    });
    // A key may only ever belong to one app user id (replay of a stolen attestation).
    const owner = await ctx.store.cacheGet<string>(INTEGRITY_SCOPE, ownerKey(input.keyId), ctx.now());
    if (owner && owner !== userId) return { ok: false, reason: 'key_bound_to_other_user' };
    if (!(await writeAttestedKey(ctx, userId, input.keyId, key))) return { ok: false, reason: 'erased_during_registration' };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof AppAttestError ? e.reason : 'verify_error' };
  }
}

/**
 * Deletion request, after the user's scope was erased: removes every shared App Attest ownership
 * record that names `userId`, expired or not. `keyIds` come from what `eraseScope` reported deleting
 * from the user's scope (`appAttestKeyIds`: its index entries plus its `aakey:` records, for keys
 * registered before the index existed). Taking them from the atomic erase leaves no window in which a concurrent
 * registration is missed (registerAppAttestKey undoes one whose index was erased under it). A record
 * now naming another user is left alone. Returns how many records were deleted.
 */
export async function forgetAppAttestOwnership(store: QuotaStore, userId: string, keyIds: string[]): Promise<number> {
  let deleted = 0;
  for (const keyId of keyIds) if (await store.cacheDeleteIf(INTEGRITY_SCOPE, ownerKey(keyId), userId)) deleted++;
  return deleted;
}

/** Key ids named by the cache entries an erased user scope held (index entries and `aakey:` records). */
export function appAttestKeyIds(erasedCacheKeys: string[]): string[] {
  const keyIds = new Set<string>();
  for (const k of erasedCacheKeys) {
    if (k.startsWith(APP_ATTEST_INDEX_PREFIX)) keyIds.add(k.slice(APP_ATTEST_INDEX_PREFIX.length));
    else if (k.startsWith('aakey:')) keyIds.add(k.slice('aakey:'.length));
  }
  return [...keyIds];
}

/**
 * Erasure failed after the user's scope was erased: writes the index entries back (nothing else), so a
 * repeated deletion request can still find the shared ownership records.
 */
export async function reindexAppAttestKeys(store: QuotaStore, userId: string, keyIds: string[], now: number): Promise<void> {
  const expiresAt = now + ATTESTED_KEY_TTL_MS + APP_ATTEST_INDEX_GRACE_MS;
  for (const keyId of keyIds) await store.cachePut(userScope(userId), indexKey(keyId), 1, expiresAt);
}

export type IntegrityOutcome =
  | { status: 'verified'; platform: 'ios' | 'android' }
  | { status: 'missing' }
  | { status: 'failed'; platform: 'ios' | 'android' | 'unknown'; reason: string };

/**
 * Client data bound by both platforms: the exact raw request body followed by the
 * challenge. iOS: generateAssertion(keyId, body + challenge) → clientDataHash = SHA256(body + challenge).
 * Android: requestHash = hex(SHA256(body + challenge)).
 */
export const clientData = (rawBody: string, challenge: string) => rawBody + challenge;

export async function verifyRequestIntegrity(ctx: Ctx, userId: string, headers: Headers, rawBody: string): Promise<IntegrityOutcome> {
  const platform = headers.get('x-integrity-platform');
  const challenge = headers.get('x-integrity-challenge') ?? '';
  if (!platform) return { status: 'missing' };
  if (platform !== 'ios' && platform !== 'android') return { status: 'failed', platform: 'unknown', reason: 'platform' };
  const fail = (reason: string): IntegrityOutcome => ({ status: 'failed', platform, reason });
  if (!(await consumeChallenge(ctx, userId, challenge))) return fail('challenge_invalid');
  const cfg = ctx.integrity.config;
  const dataHash = await sha256(utf8(clientData(rawBody, challenge)));

  if (platform === 'ios') {
    if (!cfg.appleAppId) return fail('not_configured');
    const keyId = headers.get('x-integrity-key-id') ?? '';
    const assertion = headers.get('x-integrity-assertion') ?? '';
    if (!KEY_ID_RE.test(keyId)) return fail('key_id');
    const scope = userScope(userId);
    const stored = await ctx.store.cacheGet<StoredKey>(scope, `aakey:${keyId}`, ctx.now());
    if (!stored) return fail('key_not_attested');
    // Keys registered while development keys were allowed stop working once the flag is off.
    if (stored.environment === 'development' && !cfg.allowDevelopmentKeys) return fail('development_key_rejected');
    try {
      const previous = await ctx.store.get(scope, `aactr:${keyId}`);
      const { counter } = await verifyAssertion({
        assertion: fromBase64(assertion),
        clientDataHash: dataHash,
        publicKeySpki: stored.publicKeySpki,
        appId: cfg.appleAppId,
        previousCounter: previous,
      });
      // Atomic compare-and-advance closes the race between two concurrent replays.
      if (!(await ctx.store.advance(scope, `aactr:${keyId}`, counter))) return fail('counter_not_increasing');
      await renewAttestedKeyIfDue(ctx, userId, keyId, stored);
      return { status: 'verified', platform };
    } catch (e) {
      return fail(e instanceof AppAttestError ? e.reason : 'assertion_error');
    }
  }

  if (!cfg.androidPackage || !ctx.integrity.decodePlayToken) return fail('not_configured');
  const token = headers.get('x-integrity-token') ?? '';
  if (token.length < 16 || token.length > 8192) return fail('token');
  let payload: PlayIntegrityPayload;
  try {
    payload = await ctx.integrity.decodePlayToken(token, cfg.androidPackage);
  } catch {
    return fail('verifier_unavailable');
  }
  const reason = evaluatePlayVerdict(payload, {
    packageName: cfg.androidPackage,
    certDigests: cfg.androidCertDigests,
    requestHash: toHex(dataHash),
    now: ctx.now(),
    maxAgeMs: cfg.challengeTtlMs,
  });
  return reason ? fail(reason) : { status: 'verified', platform };
}

export const isPaying = (e: Entitlement) => e.plan !== 'free' || e.creditPacks > 0;

export type IntegrityDecision = 'allow' | 'block' | 'limit';

/**
 * Policy. off/report never block. enforce: free tier without a verified install is
 * blocked; paying users are never hard-blocked by integrity (they get a daily cap instead).
 */
export function decideIntegrity(mode: IntegrityMode, outcome: IntegrityOutcome, ent: Entitlement, paidRequiresIntegrity = false): IntegrityDecision {
  if (mode !== 'enforce' || outcome.status === 'verified') return 'allow';
  return isPaying(ent) && !paidRequiresIntegrity ? 'limit' : 'block';
}
