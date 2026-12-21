/** Purchase access + usage counters (derived from RevenueCat; never hardcoded). */
import { create } from 'zustand';

import { AccessState, FREE_ACCESS, UsageState } from '../features/monetization/entitlements';

/**
 * How long after a purchase or restore a quota error is read as "Pro is still activating". The AI
 * server keeps a free entitlement for 30 s after a 402 before it asks RevenueCat again.
 */
export const PRO_ACTIVATION_GRACE_MS = 60_000;

interface AccessStore {
  access: AccessState;
  usage: UsageState;
  loaded: boolean;
  /** When a purchase or restore granted Pro in this session (epoch ms); memory only. */
  proGrantedAt: number | null;
  setAccess(a: AccessState): void;
  setUsage(u: Partial<UsageState>): void;
  markProGranted(at?: number): void;
}

export const useAccess = create<AccessStore>((set) => ({
  access: FREE_ACCESS,
  usage: { voiceFollowSessionsUsed: 0 },
  loaded: false,
  proGrantedAt: null,
  setAccess: (access) => set({ access, loaded: true }),
  setUsage: (u) => set((s) => ({ usage: { ...s.usage, ...u } })),
  markProGranted: (at = Date.now()) => set({ proGrantedAt: at }),
}));

/** True while the app has Pro from a purchase or restore made in the last PRO_ACTIVATION_GRACE_MS. */
export function proJustGranted(now = Date.now()): boolean {
  const { access, proGrantedAt } = useAccess.getState();
  return access.isPro && proGrantedAt !== null && now - proGrantedAt >= 0 && now - proGrantedAt < PRO_ACTIVATION_GRACE_MS;
}
