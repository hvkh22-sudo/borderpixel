/**
 * Per-device test overrides set from the hidden diagnostics screen and kept
 * in KV. They exist for device testing (switch the iOS Voice Follow audio
 * strategy if VF-01 fails, try burn-in in internal builds only, send AI
 * requests without integrity headers) and never block recording: every value falls back to the build
 * default when unset or unreadable.
 */
import { create } from 'zustand';

import { parseIosVoiceFollowAudio, type IosVoiceFollowAudio } from '../features/platform/audioStrategy';
import type { FeatureFlags } from '../features/platform/support';
import { config, flags } from './config';
import { getRepositories } from './db';

export type FlagOverride = 'default' | 'on' | 'off';

export interface DiagnosticsOverrides {
  /** null = build default (`config.iosVoiceFollowAudio`). */
  iosVoiceFollowAudio: IosVoiceFollowAudio | null;
  burnIn: FlagOverride;
  /** Send App Attest / Play Integrity headers with AI requests (on by default). */
  integrityHeaders: boolean;
}

export const DEFAULT_OVERRIDES: DiagnosticsOverrides = { iosVoiceFollowAudio: null, burnIn: 'default', integrityHeaders: true };
export const OVERRIDES_KEY = 'diagnostics.overrides.v1';

/** Validates a stored value field by field; anything unknown becomes the default. */
export function parseOverrides(raw: unknown): DiagnosticsOverrides {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    iosVoiceFollowAudio: parseIosVoiceFollowAudio(o.iosVoiceFollowAudio),
    burnIn: o.burnIn === 'on' || o.burnIn === 'off' ? o.burnIn : 'default',
    integrityHeaders: typeof o.integrityHeaders === 'boolean' ? o.integrityHeaders : true,
  };
}

interface OverridesStore extends DiagnosticsOverrides {
  /** The values in memory include the stored ones. */
  hydrated: boolean;
  hydrate(raw: unknown): void;
  /** Applies at once and persists (best effort). */
  set(patch: Partial<DiagnosticsOverrides>): Promise<void>;
  reset(): Promise<void>;
}

const snapshot = (s: DiagnosticsOverrides): DiagnosticsOverrides => ({
  iosVoiceFollowAudio: s.iosVoiceFollowAudio,
  burnIn: s.burnIn,
  integrityHeaders: s.integrityHeaders,
});

/** Values set before the stored ones were read (storage opened late); they win over them. */
let early: Partial<DiagnosticsOverrides> = {};

export const useDiagnosticsOverrides = create<OverridesStore>((set, get) => {
  async function save(): Promise<void> {
    try {
      const { kv } = await getRepositories();
      if (!get().hydrated) {
        const raw = await kv.get<unknown>(OVERRIDES_KEY, null);
        // Unless reset or hydrate ran meanwhile: then memory is already complete.
        if (!get().hydrated) set({ ...parseOverrides({ ...parseOverrides(raw), ...early }), hydrated: true });
      }
      await kv.set(OVERRIDES_KEY, snapshot(get()));
    } catch {
      // Kept for this session only (and merged by a later save).
    }
  }
  return {
    ...DEFAULT_OVERRIDES,
    hydrated: false,
    hydrate: (raw) => {
      early = {};
      set({ ...parseOverrides(raw), hydrated: true });
    },
    set: async (patch) => {
      if (!get().hydrated) early = { ...early, ...patch };
      set(parseOverrides({ ...snapshot(get()), ...patch }));
      await save();
    },
    reset: async () => {
      early = {};
      set({ ...DEFAULT_OVERRIDES, hydrated: true });
      await save();
    },
  };
});

export function effectiveIosVoiceFollowAudio(o: DiagnosticsOverrides = useDiagnosticsOverrides.getState()): IosVoiceFollowAudio {
  return o.iosVoiceFollowAudio ?? config.iosVoiceFollowAudio;
}

/**
 * Whether this build honours the burn-in override. Only internal builds set
 * EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES=on (eas.json development and preview); the store builds do not,
 * so a hidden menu can never turn burn-in on in the binary that reaches the stores (founder
 * decision 2026-12-13, App Review 2.3.1). Read directly from process.env so Expo inlines it.
 */
export function burnInOverrideAllowed(): boolean {
  return process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES === 'on';
}

/** Build flags with the device overrides applied (the burn-in override only where the build allows it). */
export function effectiveFlags(
  o: DiagnosticsOverrides = useDiagnosticsOverrides.getState(),
  allowBurnInOverride: boolean = burnInOverrideAllowed(),
): FeatureFlags & { aiStudio: boolean } {
  if (!allowBurnInOverride || o.burnIn === 'default') return { ...flags };
  return { ...flags, burnIn: o.burnIn === 'on' };
}

export function integrityHeadersEnabled(): boolean {
  return useDiagnosticsOverrides.getState().integrityHeaders;
}
