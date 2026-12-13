/**
 * Cloudflare Worker entry. Secrets (ANTHROPIC_API_KEY, REVENUECAT_SECRET_KEY)
 * are set with `wrangler secret put` and never leave the server.
 */
import { DurableObject } from 'cloudflare:workers';

import { handleAdmin } from './admin';
import { fetchEntitlement } from './entitlements';
import { handle, type HandlerConfig } from './handler';
import { aiGate } from './gate';
import { INTEGRITY_DEFAULTS, parseIntegrityMode, type IntegrityDeps } from './integrity';
import { AnthropicLlm } from './llm';
import { decodeIntegrityToken, parseServiceAccount } from './playIntegrity';
import {
  CACHE_PREFIX,
  PRUNE_BATCH,
  dayCounterPrefix,
  nextDayPruneAt,
  pruneCacheBatch,
  pruneDayCounters,
  rememberDayPrefix,
  staleDayKeys,
  utcDay,
  type PrunableStorage,
  type QuotaStore,
} from './quota';

export interface Env {
  ANTHROPIC_API_KEY: string;
  REVENUECAT_SECRET_KEY: string;
  MODEL: string;
  MAX_OUTPUT_TOKENS: string;
  FREE_PER_MONTH: string;
  PRO_PER_MONTH: string;
  LIFETIME_GRANT: string;
  CREDIT_PACK_SIZE: string;
  IP_PER_DAY: string;
  DAILY_BUDGET_USD: string;
  INPUT_USD_PER_MTOK: string;
  OUTPUT_USD_PER_MTOK: string;
  /** Share of the daily budget the free tier may use (0..1, default 0.5): free traffic can't lock out payers. */
  FREE_BUDGET_SHARE?: string;
  /** Kill switch: anything but "true" disables AI (no billable calls). */
  AI_ENABLED: string;
  /** Device integrity enforcement: off | report (default) | enforce. */
  INTEGRITY_MODE?: string;
  /** "true" lifts the deploy gate (AI on while integrity is not enforced); for on-device testing only. */
  AI_ALLOW_UNENFORCED?: string;
  APPLE_TEAM_ID?: string;
  IOS_BUNDLE_ID?: string;
  /** "true" accepts App Attest development-environment keys (dev builds). */
  APP_ATTEST_ALLOW_DEVELOPMENT?: string;
  ANDROID_PACKAGE?: string;
  /** Comma-separated base64url SHA-256 digests of the Play app-signing certificate. */
  ANDROID_CERT_SHA256?: string;
  /** Secret: Google service-account JSON with access to the Play Integrity API. */
  PLAY_INTEGRITY_SA_JSON?: string;
  UNVERIFIED_PAID_PER_DAY?: string;
  PAID_REQUIRES_INTEGRITY?: string;
  /** 'true' lets sandbox (test) purchases grant paid AI allowances. Off in production. */
  ALLOW_SANDBOX_PURCHASES?: string;
  /**
   * Secret (optional): bearer token for POST /admin/delete-user (data deletion requests). Unset or
   * shorter than 32 characters → the route does not exist. See docs/launch/data-deletion-runbook.md.
   */
  ADMIN_TOKEN?: string;
  COUNTERS: DurableObjectNamespace<Counters>;
}

/** One instance per scope (user, IP, global); storage ops are serialized. */
export class Counters extends DurableObject {
  /**
   * Daily counters (`d:2026-11-01`, per IP and per user) are only needed for their day: earlier days
   * of the same counter are deleted when a new day is written, and an alarm shortly after UTC
   * midnight deletes the rest, so per-IP data stays short-lived as the privacy policy says even for
   * an address that never comes back. Monthly and lifetime counters are kept.
   */
  private async pruneOlderDays(key: string): Promise<void> {
    const prefix = dayCounterPrefix(key);
    if (!prefix) return;
    const existing = await this.ctx.storage.list({ prefix });
    const stale = staleDayKeys([...existing.keys()], key);
    if (stale.length) await this.ctx.storage.delete(stale);
    await rememberDayPrefix(this.storage(), key);
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(nextDayPruneAt(Date.now()));
  }

  /** Nightly: delete the day counters of earlier days; re-arm only while today's counters remain. */
  async alarm(): Promise<void> {
    const now = Date.now();
    const left = await pruneDayCounters(this.storage(), utcDay(now));
    if (left) await this.ctx.storage.setAlarm(nextDayPruneAt(now));
  }

  private storage(): PrunableStorage {
    return this.ctx.storage as unknown as PrunableStorage;
  }

  /** Expired cache entries (integrity challenges never redeemed, old key bindings) are removed, a bounded batch per write. */
  private pruneExpiredCache(now: number): Promise<number> {
    return pruneCacheBatch(this.storage(), now);
  }

  async consume(key: string, limit: number): Promise<{ allowed: boolean; used: number }> {
    const used = ((await this.ctx.storage.get<number>(key)) ?? 0) + 1;
    if (used > limit) return { allowed: false, used: used - 1 };
    if (used === 1) await this.pruneOlderDays(key);
    await this.ctx.storage.put(key, used);
    return { allowed: true, used };
  }
  async refund(key: string): Promise<void> {
    const used = (await this.ctx.storage.get<number>(key)) ?? 0;
    await this.ctx.storage.put(key, Math.max(0, used - 1));
  }
  async read(key: string): Promise<number> {
    return (await this.ctx.storage.get<number>(key)) ?? 0;
  }
  async add(key: string, amount: number): Promise<number> {
    const prev = await this.ctx.storage.get<number>(key);
    if (prev === undefined) await this.pruneOlderDays(key);
    const v = (prev ?? 0) + amount;
    await this.ctx.storage.put(key, v);
    return v;
  }
  async reserve(key: string, amount: number, limit: number): Promise<boolean> {
    const prev = await this.ctx.storage.get<number>(key);
    if (prev === undefined) await this.pruneOlderDays(key);
    const v = (prev ?? 0) + amount;
    if (v > limit) return false;
    await this.ctx.storage.put(key, v);
    return true;
  }
  async cacheGet(key: string, now: number): Promise<unknown> {
    const e = await this.ctx.storage.get<{ value: unknown; expiresAt: number }>(`cache:${key}`);
    return e && e.expiresAt > now ? e.value : null;
  }
  async cachePut(key: string, value: unknown, expiresAt: number): Promise<void> {
    await this.pruneExpiredCache(Date.now());
    await this.ctx.storage.put(`cache:${key}`, { value, expiresAt });
  }
  async cacheTake(key: string, now: number): Promise<unknown> {
    const e = await this.ctx.storage.get<{ value: unknown; expiresAt: number }>(`cache:${key}`);
    if (e) await this.ctx.storage.delete(`cache:${key}`);
    return e && e.expiresAt > now ? e.value : null;
  }
  async advance(key: string, value: number): Promise<boolean> {
    if (value <= ((await this.ctx.storage.get<number>(key)) ?? 0)) return false;
    await this.ctx.storage.put(key, value);
    return true;
  }
  /** All keys under `prefix`, a page at a time (a user's cache entries stay few). */
  private async keysWithPrefix(prefix: string): Promise<string[]> {
    const out: string[] = [];
    let startAfter: string | undefined;
    for (;;) {
      const page = await this.ctx.storage.list({ prefix, startAfter, limit: PRUNE_BATCH });
      const keys = [...page.keys()];
      out.push(...keys.map((k) => k.slice(prefix.length)));
      if (keys.length < PRUNE_BATCH) return out;
      startAfter = keys[keys.length - 1];
    }
  }
  async cacheDeleteIf(key: string, value: string): Promise<boolean> {
    const e = await this.ctx.storage.get<{ value: unknown }>(`${CACHE_PREFIX}${key}`);
    if (e?.value !== value) return false;
    await this.ctx.storage.delete(`${CACHE_PREFIX}${key}`);
    return true;
  }
  /**
   * Data deletion request: the whole object's storage, and the day-counter alarm, are removed.
   * Returns the names of the cache entries that were deleted. Atomic: the object's input gate holds
   * other requests back while this method awaits only its own storage, so no write lands between
   * the listing and deleteAll().
   */
  async eraseScope(): Promise<string[]> {
    const erased = await this.keysWithPrefix(CACHE_PREFIX);
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return erased;
  }
}

class DurableQuotaStore implements QuotaStore {
  constructor(private readonly ns: DurableObjectNamespace<Counters>) {}
  private stub(scope: string) {
    return this.ns.get(this.ns.idFromName(scope));
  }
  consume(scope: string, key: string, limit: number) {
    return this.stub(scope).consume(key, limit);
  }
  refund(scope: string, key: string) {
    return this.stub(scope).refund(key);
  }
  get(scope: string, key: string) {
    return this.stub(scope).read(key);
  }
  add(scope: string, key: string, amount: number) {
    return this.stub(scope).add(key, amount);
  }
  reserve(scope: string, key: string, amount: number, limit: number) {
    return this.stub(scope).reserve(key, amount, limit);
  }
  async cacheGet<T>(scope: string, key: string, now: number) {
    return (await this.stub(scope).cacheGet(key, now)) as T | null;
  }
  cachePut<T>(scope: string, key: string, value: T, expiresAt: number) {
    return this.stub(scope).cachePut(key, value, expiresAt);
  }
  async cacheTake<T>(scope: string, key: string, now: number) {
    return (await this.stub(scope).cacheTake(key, now)) as T | null;
  }
  advance(scope: string, key: string, value: number) {
    return this.stub(scope).advance(key, value);
  }
  cacheDeleteIf(scope: string, key: string, value: string) {
    return this.stub(scope).cacheDeleteIf(key, value);
  }
  eraseScope(scope: string) {
    return this.stub(scope).eraseScope();
  }
}

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

function integrityDeps(env: Env): IntegrityDeps {
  const sa = env.PLAY_INTEGRITY_SA_JSON ? parseServiceAccount(env.PLAY_INTEGRITY_SA_JSON) : null;
  return {
    config: {
      mode: parseIntegrityMode(env.INTEGRITY_MODE),
      appleAppId: env.APPLE_TEAM_ID && env.IOS_BUNDLE_ID ? `${env.APPLE_TEAM_ID}.${env.IOS_BUNDLE_ID}` : null,
      allowDevelopmentKeys: env.APP_ATTEST_ALLOW_DEVELOPMENT === 'true',
      androidPackage: env.ANDROID_PACKAGE || null,
      androidCertDigests: (env.ANDROID_CERT_SHA256 ?? '').split(',').map((d) => d.trim()).filter(Boolean),
      ...INTEGRITY_DEFAULTS,
      unverifiedPaidPerDay: num(env.UNVERIFIED_PAID_PER_DAY, INTEGRITY_DEFAULTS.unverifiedPaidPerDay),
      paidRequiresIntegrity: env.PAID_REQUIRES_INTEGRITY === 'true',
    },
    decodePlayToken: sa ? (token, pkg) => decodeIntegrityToken(token, pkg, sa, Date.now()) : undefined,
  };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const log = (entry: Record<string, string | number>) => console.log(JSON.stringify(entry));
    // Before the AI gate: deletion requests must work while AI is switched off. Disabled or not an
    // admin request → null, and the request continues exactly like any other path.
    const admin = await handleAdmin(req, { store: new DurableQuotaStore(env.COUNTERS), adminToken: env.ADMIN_TOKEN, log });
    if (admin) return admin;
    const gate = aiGate(env);
    if (!gate.open) {
      return new Response(JSON.stringify({ error: gate.error }), { status: gate.status, headers: { 'content-type': 'application/json' } });
    }
    const config: HandlerConfig = {
      freePerMonth: num(env.FREE_PER_MONTH, 5),
      proPerMonth: num(env.PRO_PER_MONTH, 150),
      lifetimeGrant: num(env.LIFETIME_GRANT, 300),
      creditPackSize: num(env.CREDIT_PACK_SIZE, 100),
      ipPerDay: num(env.IP_PER_DAY, 40),
      dailyBudgetUsd: num(env.DAILY_BUDGET_USD, 5),
      inputUsdPerMTok: num(env.INPUT_USD_PER_MTOK, 4),
      outputUsdPerMTok: num(env.OUTPUT_USD_PER_MTOK, 20),
      maxOutputTokens: num(env.MAX_OUTPUT_TOKENS, 4000),
      freeBudgetShare: Math.min(1, num(env.FREE_BUDGET_SHARE, 0.5)),
    };
    return handle(req, {
      store: new DurableQuotaStore(env.COUNTERS),
      llm: new AnthropicLlm(env.ANTHROPIC_API_KEY, env.MODEL),
      entitlement: (id) => fetchEntitlement(id, env.REVENUECAT_SECRET_KEY, Date.now(), env.ALLOW_SANDBOX_PURCHASES === 'true'),
      now: Date.now,
      config,
      log,
      integrity: integrityDeps(env),
    });
  },
};
