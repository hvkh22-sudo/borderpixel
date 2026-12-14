/**
 * Numeric settings from Worker environment variables (pure, unit-tested).
 *
 * A variable left blank in the Cloudflare dashboard arrives as '' and `Number('')` is 0, which would
 * silently turn a limit such as PRO_PER_MONTH or MAX_OUTPUT_TOKENS into 0. Blank, whitespace-only,
 * negative, non-finite and non-numeric values therefore keep the default; an explicit '0' is kept.
 */
import type { HandlerConfig } from './handler';

export function envNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** The environment variables that configure quotas, budget and pricing. */
export interface ConfigEnv {
  FREE_PER_MONTH?: string;
  PRO_PER_MONTH?: string;
  LIFETIME_GRANT?: string;
  CREDIT_PACK_SIZE?: string;
  IP_PER_DAY?: string;
  DAILY_BUDGET_USD?: string;
  INPUT_USD_PER_MTOK?: string;
  OUTPUT_USD_PER_MTOK?: string;
  MAX_OUTPUT_TOKENS?: string;
  FREE_BUDGET_SHARE?: string;
}

export function configFromEnv(env: ConfigEnv): HandlerConfig {
  return {
    freePerMonth: envNumber(env.FREE_PER_MONTH, 5),
    proPerMonth: envNumber(env.PRO_PER_MONTH, 150),
    lifetimeGrant: envNumber(env.LIFETIME_GRANT, 300),
    creditPackSize: envNumber(env.CREDIT_PACK_SIZE, 100),
    ipPerDay: envNumber(env.IP_PER_DAY, 40),
    dailyBudgetUsd: envNumber(env.DAILY_BUDGET_USD, 5),
    inputUsdPerMTok: envNumber(env.INPUT_USD_PER_MTOK, 4),
    outputUsdPerMTok: envNumber(env.OUTPUT_USD_PER_MTOK, 20),
    maxOutputTokens: envNumber(env.MAX_OUTPUT_TOKENS, 4000),
    freeBudgetShare: Math.min(1, envNumber(env.FREE_BUDGET_SHARE, 0.5)),
  };
}
