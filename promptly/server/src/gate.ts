import { parseIntegrityMode } from './integrity';

/**
 * The deploy gate from docs/architecture/ai-proxy.md, in code: AI must not serve real traffic while
 * device integrity is not enforced (random user IDs from rotating IPs could drain the free daily
 * budget, and a copied user ID could spend a paying user's quota). On-device verification needs AI on
 * with integrity in `report`, so `AI_ALLOW_UNENFORCED=true` lifts the gate on purpose, for testing.
 */
export type GateResult = { open: true } | { open: false; status: 503; error: 'temporarily_unavailable' | 'integrity_not_enforced' };

export function aiGate(env: { AI_ENABLED?: string; INTEGRITY_MODE?: string; AI_ALLOW_UNENFORCED?: string }): GateResult {
  if (env.AI_ENABLED !== 'true') return { open: false, status: 503, error: 'temporarily_unavailable' };
  if (parseIntegrityMode(env.INTEGRITY_MODE) !== 'enforce' && env.AI_ALLOW_UNENFORCED !== 'true') {
    return { open: false, status: 503, error: 'integrity_not_enforced' };
  }
  return { open: true };
}
