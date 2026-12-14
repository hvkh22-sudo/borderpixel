import { describe, expect, it } from 'vitest';

import { configFromEnv, envNumber } from '../src/config';

describe('envNumber: a dashboard variable that is blank or malformed keeps the default', () => {
  it.each([
    ['', 9],
    [' ', 9],
    ['\t\n', 9],
    ['-1', 9],
    ['abc', 9],
    ['Infinity', 9],
    [undefined, 9],
    ['7', 7],
    [' 7 ', 7],
    ['0', 0], // an explicit 0 is a real setting (for example no free requests)
    ['0.25', 0.25],
  ])('%j -> %d', (raw, expected) => {
    expect(envNumber(raw, 9)).toBe(expected);
  });
});

describe('configFromEnv', () => {
  const DEFAULTS = {
    freePerMonth: 5,
    proPerMonth: 150,
    lifetimeGrant: 300,
    creditPackSize: 100,
    ipPerDay: 40,
    dailyBudgetUsd: 5,
    inputUsdPerMTok: 4,
    outputUsdPerMTok: 20,
    maxOutputTokens: 4000,
    freeBudgetShare: 0.5,
  };

  it('uses the defaults when nothing is set', () => {
    expect(configFromEnv({})).toEqual(DEFAULTS);
  });

  it('uses the defaults when every variable is left blank in the dashboard, never 0', () => {
    const blank = {
      FREE_PER_MONTH: '',
      PRO_PER_MONTH: '',
      LIFETIME_GRANT: ' ',
      CREDIT_PACK_SIZE: '',
      IP_PER_DAY: '',
      DAILY_BUDGET_USD: '',
      INPUT_USD_PER_MTOK: '',
      OUTPUT_USD_PER_MTOK: '',
      MAX_OUTPUT_TOKENS: '',
      FREE_BUDGET_SHARE: '',
    };
    expect(configFromEnv(blank)).toEqual(DEFAULTS);
  });

  it('reads set values, ignores malformed ones and caps the free budget share at 1', () => {
    const c = configFromEnv({ PRO_PER_MONTH: '7', MAX_OUTPUT_TOKENS: 'abc', IP_PER_DAY: '-1', FREE_PER_MONTH: '0', FREE_BUDGET_SHARE: '3' });
    expect(c.proPerMonth).toBe(7);
    expect(c.maxOutputTokens).toBe(4000);
    expect(c.ipPerDay).toBe(40);
    expect(c.freePerMonth).toBe(0);
    expect(c.freeBudgetShare).toBe(1);
  });
});
