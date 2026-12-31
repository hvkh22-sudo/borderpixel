/**
 * Asks iOS for the user's age range where a law requires apps to ask (California AB 1043 from
 * 2027-01-01, Texas SB 2420, Brazil; docs/launch/age-signal.md). iOS itself says whether this user is
 * covered, so everyone else sees nothing, and it shows its own sheet if it needs the user's answer.
 *
 * The answer is dropped: Camfident has the same content for every age, so nothing depends on it. It is
 * never stored, logged or sent (Purchases and analytics included). Only "asked" is stored, once the
 * user has shared or declined; any failure leaves it unset and the next launch tries again.
 *
 * iOS only: the package is left out of Android builds (package.json, expo.autolinking), which need
 * Google Play's own service. The native module is looked up by name, so a build without it does nothing.
 */
import { requireOptionalNativeModule } from 'expo';
import type { AgeRangeRequest } from 'expo-age-range';
import { AppState, Platform } from 'react-native';

import { isAnyRecordingActive } from '../features/recording/orphanRecovery';
import { getRepositories } from './db';
import { logDiagnostic } from './diagnosticsLog';

export const AGE_SIGNAL_KEY = 'ageSignal.v1';

/** The ages the laws draw lines at: under 13, 13 to 15, 16 and 17, adult. */
const AGE_GATES: AgeRangeRequest = { threshold1: 13, threshold2: 16, threshold3: 18 };

interface AgeRangeNative {
  isEligibleForAgeFeaturesAsync(): Promise<boolean | null>;
  requestAgeRangeAsync(gates: AgeRangeRequest): Promise<unknown>;
}

const codeOf = (e: unknown) => (e as { code?: unknown } | null)?.code;

/** The sheet needs the app in front; a cold start can still be 'inactive' or 'unknown' here. */
function inForeground(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise((resolve) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sub.remove();
      resolve();
    });
  });
}

let running: Promise<void> | null = null;

async function ask(): Promise<void> {
  try {
    const native = requireOptionalNativeModule<AgeRangeNative>('ExpoAgeRange');
    if (!native) return;
    const { kv } = await getRepositories();
    if (await kv.get<unknown>(AGE_SIGNAL_KEY, null)) return;
    // null below iOS 26.2, where the system cannot tell (and would report a made-up adult): no request.
    if ((await native.isEligibleForAgeFeaturesAsync()) !== true) return;
    await inForeground();
    // Never over a take: the next launch asks.
    if (isAnyRecordingActive()) return;
    try {
      await native.requestAgeRangeAsync(AGE_GATES);
    } catch (e) {
      if (codeOf(e) !== 'ERR_AGE_RANGE_USER_DECLINED') throw e;
    }
    await kv.set(AGE_SIGNAL_KEY, { asked: true });
  } catch (e) {
    // Not signed in to iCloud, a simulator, or no entitlement: ordinary, and it would fill the log at
    // every launch.
    if (codeOf(e) !== 'ERR_AGE_RANGE_NOT_AVAILABLE') logDiagnostic('js', 'age_signal_failed', e);
  }
}

/** Best effort, at most one request at a time: never throws, never holds up the first screen. */
export function requestAgeSignalIfRequired(): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve();
  running ??= ask().finally(() => {
    running = null;
  });
  return running;
}
