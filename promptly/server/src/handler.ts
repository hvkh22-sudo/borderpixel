/**
 * Request handling, independent of the Workers runtime (fully unit-tested).
 * Order: validate → IP limit → entitlement → device integrity → quota →
 * budget reservation (worst case) → LLM → settle spend. Script text is never logged.
 */
import {
  INTEGRITY_DEFAULTS,
  decideIntegrity,
  issueChallenge,
  registerAppAttestKey,
  verifyRequestIntegrity,
  type IntegrityDeps,
} from './integrity';
import { LlmError, type LlmUsage } from './llm';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompts';
import type { QuotaStore } from './quota';
import type { Entitlement, LlmClient, LlmResult, StudioResponse } from './types';
import { LIMITS, isValidAppUserId, parseStudioRequest } from './validate';

export interface HandlerConfig {
  freePerMonth: number;
  proPerMonth: number;
  lifetimeGrant: number;
  creditPackSize: number;
  ipPerDay: number;
  dailyBudgetUsd: number;
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
  /** Output cap per request (the hook tool uses less). */
  maxOutputTokens: number;
  /** Share of the daily budget free-tier requests may use, so free traffic can't lock out payers. */
  freeBudgetShare: number;
}

export interface Deps {
  store: QuotaStore;
  llm: LlmClient;
  entitlement: (userId: string) => Promise<Entitlement>;
  now: () => number;
  config: HandlerConfig;
  log: (entry: Record<string, string | number>) => void;
  /** Device integrity (App Attest / Play Integrity). Omitted → mode "off". */
  integrity?: IntegrityDeps;
}

const INTEGRITY_OFF: IntegrityDeps = {
  config: {
    mode: 'off',
    appleAppId: null,
    allowDevelopmentKeys: false,
    androidPackage: null,
    androidCertDigests: [],
    ...INTEGRITY_DEFAULTS,
  },
};

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Paid entitlements rarely change, so they are cached long. */
const ENTITLEMENT_TTL_MS = 10 * 60 * 1000;
/**
 * Free entitlements are cached briefly: a user who just bought Pro must not keep being charged
 * against (and shown the remaining of) the free allowance until a long TTL runs out.
 */
const FREE_ENTITLEMENT_TTL_MS = 60 * 1000;
const MICRO = 1_000_000;
/** Three one- or two-sentence openings fit comfortably. */
/** Upper bound for the structured-output schema and tool definitions in the request. */
const SCHEMA_TOKEN_ALLOWANCE = 2_000;
const HOOK_MAX_TOKENS = 800;

function periodKeys(now: number) {
  const d = new Date(now);
  const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const day = `${month}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { month, day, monthResetsAt: new Date(next).toISOString() };
}

/** A cached entitlement older than this is re-checked once when quota runs out (the user may have just subscribed). */
const ENTITLEMENT_RECHECK_MS = 30 * 1000;

type CachedEntitlement = Entitlement & { fetchedAt?: number };

/** Thrown when a caller's per-address lookup budget refuses a RevenueCat lookup. */
class LookupLimited extends Error {}

async function resolveEntitlement(
  deps: Deps,
  userId: string,
  opts: { bypassCache?: boolean; beforeLookup?: () => Promise<boolean> } = {},
): Promise<{ e: Entitlement; fetchedAt: number }> {
  const now = deps.now();
  if (!opts.bypassCache) {
    const cached = await deps.store.cacheGet<CachedEntitlement>(`user:${userId}`, 'entitlement', now);
    if (cached) {
      const { fetchedAt, ...e } = cached;
      return { e, fetchedAt: fetchedAt ?? 0 };
    }
  }
  // Only a real lookup is charged: a cached entitlement costs the caller nothing.
  if (opts.beforeLookup && !(await opts.beforeLookup())) throw new LookupLimited();
  const e = await deps.entitlement(userId);
  const ttl = e.plan === 'free' ? FREE_ENTITLEMENT_TTL_MS : ENTITLEMENT_TTL_MS;
  await deps.store.cachePut<CachedEntitlement>(`user:${userId}`, 'entitlement', { ...e, fetchedAt: now }, now + ttl);
  return { e, fetchedAt: now };
}

/**
 * Base allowance per plan. Credit packs are a separate one-time pool used only
 * after the base allowance is exhausted — never re-granted monthly.
 */
function quotaFor(e: Entitlement, cfg: HandlerConfig, month: string) {
  const credits = { key: 'credits_total', limit: e.creditPacks * cfg.creditPackSize };
  if (e.plan === 'subscription') return { base: { key: `m:${month}`, limit: cfg.proPerMonth }, credits, resets: true };
  if (e.plan === 'lifetime') return { base: { key: 'lifetime_total', limit: cfg.lifetimeGrant }, credits, resets: false };
  return { base: { key: `m:${month}`, limit: cfg.freePerMonth }, credits, resets: true };
}

async function remainingFor(store: QuotaStore, scope: string, q: ReturnType<typeof quotaFor>): Promise<number> {
  const [baseUsed, creditsUsed] = await Promise.all([store.get(scope, q.base.key), store.get(scope, q.credits.key)]);
  return Math.max(0, q.base.limit - baseUsed) + Math.max(0, q.credits.limit - creditsUsed);
}

/** Reads at most `max` bytes: a chunked body without content-length cannot make us buffer more. */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * Rate-limit key for a client address. IPv6 is keyed on its /64 (one subscriber's whole block);
 * a missing address shares one bucket.
 */
export function ipKey(ip: string | null): string {
  if (!ip) return 'ip:unknown';
  if (!ip.includes(':')) return `ip:${ip}`;
  const [head = ''] = ip.split('::');
  const groups = head.split(':').filter(Boolean);
  // "::" elides zero groups; anything shorter than four groups before it is padded with zeros.
  const prefix = ip.includes('::') && groups.length < 4 ? [...groups, ...Array(4 - groups.length).fill('0')] : ip.split(':').slice(0, 4);
  return `ip6:${prefix.map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** Reads a JSON body capped at LIMITS.maxBodyBytes (413 above it, 400 when not JSON). */
export async function readJson(req: Request): Promise<{ raw: string; body: unknown } | { error: Response }> {
  const length = Number(req.headers.get('content-length') ?? '0');
  if (length > LIMITS.maxBodyBytes) return { error: json(413, { error: 'too_large' }) };
  const raw = await readCapped(req, LIMITS.maxBodyBytes);
  if (raw === null) return { error: json(413, { error: 'too_large' }) };
  try {
    return { raw, body: JSON.parse(raw) };
  } catch {
    return { error: json(400, { error: 'invalid_json' }) };
  }
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const userId = req.headers.get('x-app-user-id') ?? '';
  if (!isValidAppUserId(userId)) return json(401, { error: 'unauthorized' });
  const { month, day, monthResetsAt } = periodKeys(deps.now());

  const ip = ipKey(req.headers.get('cf-connecting-ip'));

  const integrity = deps.integrity ?? INTEGRITY_OFF;
  const ctx = { store: deps.store, now: deps.now, integrity };

  if (req.method === 'GET' && url.pathname === '/v1/balance') {
    // Each unknown user id costs a RevenueCat lookup: bounded per address like the studio route.
    const ipBalance = await deps.store.consume(ip, `b:${day}`, deps.config.ipPerDay * 5);
    if (!ipBalance.allowed) return json(429, { error: 'rate_limited' });
    // With paid quota tied to a verified device, the balance is too (signed over an empty body).
    if (integrity.config.mode === 'enforce' && integrity.config.paidRequiresIntegrity) {
      const outcome = await verifyRequestIntegrity(ctx, userId, req.headers, '');
      if (outcome.status !== 'verified') return json(403, { error: 'integrity_required' });
    }
    let e: Entitlement;
    try {
      ({ e } = await resolveEntitlement(deps, userId));
    } catch {
      return json(503, { error: 'entitlement_unavailable' });
    }
    const q = quotaFor(e, deps.config, month);
    const remaining = await remainingFor(deps.store, `user:${userId}`, q);
    return json(200, { remaining, resetsAt: q.resets ? monthResetsAt : null, plan: e.plan });
  }

  if (req.method === 'POST' && url.pathname.startsWith('/v1/integrity/')) {
    if (integrity.config.mode === 'off') return json(404, { error: 'integrity_disabled' });
    // Per-address cap (5 × IP_PER_DAY) on integrity calls. Free ids can be minted at will, so free and
    // unknown ids share it; an id whose cached entitlement is paying cannot be minted and is bounded by
    // its own per-user challenge cap, so ids spending a shared address's budget (CGNAT, office Wi-Fi)
    // must not cut a known subscriber off from signed requests. Only the cache is read: no RevenueCat
    // lookup on this path (an id not cached counts as unknown).
    const ipIntegrityAllowed = async () => {
      const cached = await deps.store
        .cacheGet<CachedEntitlement>(`user:${userId}`, 'entitlement', deps.now())
        .catch(() => null);
      if (cached && cached.plan !== 'free') return true;
      return (await deps.store.consume(ip, `i:${day}`, deps.config.ipPerDay * 5)).allowed;
    };
    if (url.pathname === '/v1/integrity/challenge') {
      // The per-address unit is spent only once the user's own daily cap allowed the challenge.
      const c = await issueChallenge(ctx, userId, day, { beforeIssue: ipIntegrityAllowed });
      return c ? json(200, c) : json(429, { error: 'rate_limited' });
    }
    if (url.pathname === '/v1/integrity/attest') {
      if (!(await ipIntegrityAllowed())) return json(429, { error: 'rate_limited' });
      const read = await readJson(req);
      if ('error' in read) return read.error;
      const b = read.body as { keyId?: unknown; attestation?: unknown; challenge?: unknown } | null;
      if (!b || typeof b.keyId !== 'string' || typeof b.attestation !== 'string' || typeof b.challenge !== 'string') {
        return json(400, { error: 'invalid_request' });
      }
      const r = await registerAppAttestKey(ctx, userId, { keyId: b.keyId, attestation: b.attestation, challenge: b.challenge });
      deps.log({ event: 'integrity_attest', platform: 'ios', status: r.ok ? 'verified' : 'failed', reason: r.ok ? '' : r.reason });
      return r.ok ? json(200, { ok: true }) : json(400, { error: 'attestation_failed' });
    }
    return json(404, { error: 'not_found' });
  }

  if (req.method !== 'POST' || url.pathname !== '/v1/studio') return json(404, { error: 'not_found' });

  const read = await readJson(req);
  if ('error' in read) return read.error;
  const { raw, body } = read;
  const parsed = parseStudioRequest(body);
  if ('error' in parsed) return json(400, { error: parsed.error });

  const { prompt, wantsAlternatives } = buildUserPrompt(parsed);
  const maxTokens = parsed.tool === 'hook' ? Math.min(HOOK_MAX_TOKENS, deps.config.maxOutputTokens) : deps.config.maxOutputTokens;
  const costMicro = (u: LlmUsage) => Math.ceil(u.inputTokens * deps.config.inputUsdPerMTok + u.outputTokens * deps.config.outputUsdPerMTok);
  // Worst case is reserved before the call (atomic, so concurrent requests can't overshoot the cap).
  // Input tokens: up to ~3 per character for emoji and rare scripts, plus the structured-output schema.
  // Settled to the billed usage afterwards.
  const reserved = costMicro({ inputTokens: 3 * (SYSTEM_PROMPT.length + prompt.length) + SCHEMA_TOKEN_ALLOWANCE, outputTokens: maxTokens });
  const dailyBudgetMicro = deps.config.dailyBudgetUsd * MICRO;
  /** The day's budget (or its free share) is spent: lasts until the next UTC day, so the app says "try again tomorrow". */
  const busyToday = (plan: Entitlement['plan'] | '') => {
    deps.log({ event: 'budget_exhausted', day, plan });
    return json(503, { error: 'busy_today' });
  };
  // Checked before anything is consumed: a spent budget costs the caller no per-IP or per-device daily
  // unit and costs no entitlement lookup. A read error falls through; the reservation below decides.
  const spentToday = await deps.store.get('global', `spend:${day}`).catch(() => 0);
  if (spentToday + reserved > dailyBudgetMicro) return busyToday('');

  // Daily caps answer 'daily_limit' (lasts until the next UTC day); 'rate_limited' is the provider's
  // short-lived 429. Both are 429, so an older app still treats them as a rate limit.
  // Each RevenueCat lookup (an id whose entitlement is not cached) is bounded per address on its own
  // counter (like /v1/balance), so the free per-IP cap below never has to apply to paid users. A cached
  // entitlement costs no unit, so ids minted on a shared address cannot lock out a known subscriber.
  let ent: Entitlement;
  let entFetchedAt: number;
  try {
    ({ e: ent, fetchedAt: entFetchedAt } = await resolveEntitlement(deps, userId, {
      beforeLookup: async () => (await deps.store.consume(ip, `l:${day}`, deps.config.ipPerDay * 5)).allowed,
    }));
  } catch (err) {
    if (err instanceof LookupLimited) return json(429, { error: 'daily_limit' });
    return json(503, { error: 'entitlement_unavailable' });
  }
  const scope = `user:${userId}`;

  /** The per-IP daily unit this request consumed, if any (given back when nothing is sent). */
  let ipDayKey: string | null = null;
  if (ent.plan === 'free') {
    // Free ids can be minted at will, so free traffic is capped per address. Paid ids cannot be minted
    // and are bounded by their own quota: a shared address (CGNAT, office Wi-Fi) must not lock them out.
    // A spent free share refuses before the unit is consumed. A read error falls through; the
    // reservation below decides.
    const spentFree = await deps.store.get('global', `spend_free:${day}`).catch(() => 0);
    if (spentFree + reserved > dailyBudgetMicro * deps.config.freeBudgetShare) return busyToday(ent.plan);
    const ipCheck = await deps.store.consume(ip, `d:${day}`, deps.config.ipPerDay);
    if (!ipCheck.allowed) return json(429, { error: 'daily_limit' });
    ipDayKey = `d:${day}`;
  }

  /** The unverified-paid daily counter this request consumed, if any (given back when nothing is sent). */
  let unverifiedKey: string | null = null;
  /** Refunds the daily units consumed so far (free per-IP, unverified-paid): for every refusal that sends nothing. */
  const refundDailyUnits = async () => {
    if (unverifiedKey) await deps.store.refund(scope, unverifiedKey).catch(() => {});
    if (ipDayKey) await deps.store.refund(ip, ipDayKey).catch(() => {});
  };
  if (integrity.config.mode !== 'off') {
    const outcome = await verifyRequestIntegrity(ctx, userId, req.headers, raw);
    const decision = decideIntegrity(integrity.config.mode, outcome, ent, integrity.config.paidRequiresIntegrity);
    deps.log({
      event: 'integrity',
      mode: integrity.config.mode,
      status: outcome.status,
      platform: outcome.status === 'missing' ? '' : outcome.platform,
      reason: outcome.status === 'failed' ? outcome.reason : '',
      plan: ent.plan,
      decision,
    });
    if (decision === 'block') {
      await refundDailyUnits();
      return json(403, { error: 'integrity_required' });
    }
    if (decision === 'limit') {
      const cap = await deps.store.consume(scope, `unverified:${day}`, integrity.config.unverifiedPaidPerDay);
      if (!cap.allowed) {
        await refundDailyUnits();
        return json(429, { error: 'daily_limit' });
      }
      unverifiedKey = `unverified:${day}`;
    }
  }

  const consumeFor = async (e: Entitlement) => {
    const q = quotaFor(e, deps.config, month);
    let key = q.base.key;
    let r = await deps.store.consume(scope, q.base.key, q.base.limit);
    if (!r.allowed && q.credits.limit > 0) {
      key = q.credits.key;
      r = await deps.store.consume(scope, q.credits.key, q.credits.limit);
    }
    return { q, chargedKey: key, allowed: r.allowed, used: r.used };
  };
  let charge = await consumeFor(ent);
  if (!charge.allowed && deps.now() - entFetchedAt > ENTITLEMENT_RECHECK_MS) {
    // A purchase made after the entitlement was cached would otherwise wait out the cache TTL.
    try {
      ({ e: ent } = await resolveEntitlement(deps, userId, { bypassCache: true }));
      charge = await consumeFor(ent);
    } catch {
      // RevenueCat unavailable: keep the cached answer.
    }
  }
  if (!charge.allowed) {
    await refundDailyUnits();
    return json(402, { error: 'quota_exceeded', remaining: 0 });
  }
  const { q, chargedKey, used } = charge;
  /**
   * Remaining allowance from what the charge already showed, for when the store can't be read.
   * Charged to credits: the base was exhausted, so this is exact. Charged to the base: its rest only
   * (the credit counter is unknown), so it never reports more than the user has.
   */
  const knownRemaining = Math.max(0, (chargedKey === q.credits.key ? q.credits.limit : q.base.limit) - used);

  const budgetKeys = [{ key: `spend:${day}`, limit: dailyBudgetMicro }];
  if (ent.plan === 'free') budgetKeys.unshift({ key: `spend_free:${day}`, limit: dailyBudgetMicro * deps.config.freeBudgetShare });
  const held: string[] = [];
  /**
   * Releases the reservations held so far and refunds the units (nothing was sent to the model): the
   * quota unit, the unverified-paid daily unit and the free per-IP daily unit. The per-IP lookup unit
   * stays spent: it paid for the entitlement lookup, and refunding it would let rotated user ids look
   * up RevenueCat without bound.
   */
  const rollback = async () => {
    for (const k of held) await deps.store.add('global', k, -reserved).catch(() => {});
    await deps.store.refund(scope, chargedKey).catch(() => {});
    await refundDailyUnits();
  };
  try {
    for (const b of budgetKeys) {
      if (!(await deps.store.reserve('global', b.key, reserved, b.limit))) {
        await rollback();
        return busyToday(ent.plan);
      }
      held.push(b.key);
    }
  } catch {
    // The counter store failed after the unit was consumed: undo it rather than escape as a bare 500.
    await rollback();
    deps.log({ event: 'store_error', stage: 'reserve', plan: ent.plan });
    return json(503, { error: 'temporarily_unavailable' });
  }
  /** Moves the reservation to the billed amount (worst case stays when the bill is unknown). */
  const settle = async (billedMicro: number) => {
    for (const k of held) await deps.store.add('global', k, billedMicro - reserved);
  };

  const started = deps.now();
  let out: LlmResult;
  try {
    out = await deps.llm.complete(SYSTEM_PROMPT, prompt, wantsAlternatives, maxTokens, req.signal);
  } catch (e) {
    const kind = e instanceof LlmError ? e.kind : 'upstream';
    // Store failures below are logged, never thrown: the mapped error JSON is always returned, and
    // the user's refund runs first so a failing budget counter cannot keep the user charged.
    // The user's request is refunded only when the provider certainly did not bill it: rejected
    // before generation (429/overloaded) or an HTTP error response. A refused or unusable answer, an
    // abandoned request, and a timeout or lost connection (bill unknown) keep their charge; otherwise
    // they could be repeated for free while the budget pays (security review 2026-11-30).
    const providerRejected =
      kind === 'rate_limited' || kind === 'overloaded' || (kind === 'upstream' && e instanceof LlmError && e.message.startsWith('status '));
    if (providerRejected) {
      try {
        await deps.store.refund(scope, chargedKey);
      } catch {
        deps.log({ event: 'store_error', stage: 'error_refund', plan: ent.plan });
      }
    }
    // Whatever the provider billed counts toward the daily budget. Rejected before generation
    // (429/overloaded) or an HTTP error response: nothing billed, so the reservation is released
    // (otherwise a persistent 400/401 from a bad model or key would let refunded retries drain the
    // daily budget). Otherwise unknown (timeout, disconnect): the worst case stays.
    const billedMicro = e instanceof LlmError && e.usage ? costMicro(e.usage) : providerRejected ? 0 : null;
    if (billedMicro !== null) {
      try {
        await settle(billedMicro);
      } catch {
        // The worst-case reservation stays counted (over-, never under-counts the budget).
        deps.log({ event: 'store_error', stage: 'error_settle', plan: ent.plan });
      }
    }
    deps.log({ event: 'studio_error', tool: parsed.tool, plan: ent.plan, kind, ms: deps.now() - started });
    if (kind === 'rate_limited') return json(429, { error: 'rate_limited' });
    if (kind === 'refused') return json(422, { error: 'refused' });
    return json(502, { error: 'upstream_error' });
  }
  // The completion was billed and is delivered: bookkeeping failures after it must not discard it.
  try {
    await settle(costMicro(out));
  } catch {
    // The worst-case reservation stays counted (over-, never under-counts the budget).
    deps.log({ event: 'store_error', stage: 'settle', plan: ent.plan });
  }
  deps.log({ event: 'studio_ok', tool: parsed.tool, plan: ent.plan, in: out.inputTokens, out: out.outputTokens, ms: deps.now() - started });
  let remaining: number;
  try {
    remaining = await remainingFor(deps.store, scope, q);
  } catch {
    deps.log({ event: 'store_error', stage: 'remaining', plan: ent.plan });
    remaining = knownRemaining;
  }
  const response: StudioResponse = {
    text: out.text,
    alternatives: wantsAlternatives ? out.alternatives : undefined,
    remaining,
  };
  return json(200, response);
}
