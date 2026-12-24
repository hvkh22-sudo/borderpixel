/**
 * App start-up: open DB, hydrate settings, configure purchases, recover
 * orphaned recordings. Each step fails independently — a purchase or storage
 * problem must never block recording. `ready` waits only for settings; orphan
 * recovery, export cleanup and purchases finish after the first screen
 * (docs/architecture/performance.md).
 */
import { reloadAppAsync } from 'expo';
import { getLocales } from 'expo-localization';
import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { AppState, Platform } from 'react-native';

import { notify } from '../components/notify';
import { deriveAccess, FREE_ACCESS } from '../features/monetization/entitlements';
import { countSavedVoiceFollowTakes, USAGE_VF_KEY } from '../features/monetization/voiceFollowUsage';
import { loadFirstRun } from '../features/onboarding/firstRun';
import { canonicalSpeechLocale, deviceSpeechLocale } from '../features/settings/speechLocales';
import { isAnyRecordingActive, isRecordingActive, recoverOrphanRecordings } from '../features/recording/orphanRecovery';
import { preferredUiLanguage, setLanguage, t } from '../localization/i18n';
import { localeIsRtl, syncLayoutDirectionOnMount } from '../localization/layoutDirection';
import { setAnalyticsEnabled, setAnalyticsSink, track } from '../services/analytics';
import { installAnalyticsTransport } from '../services/analyticsTransport';
import { getRepositories } from '../services/db';
import { diagnosticsLog, logDiagnostic } from '../services/diagnosticsLog';
import { OVERRIDES_KEY, useDiagnosticsOverrides } from '../services/diagnosticsOverrides';
import { cleanExports, cleanRecognizerPcm, cleanScratch, fileExistsAt, fileTimeMs, findOrphanRecordings } from '../services/files';
import { PromptlyMedia } from '../services/nativeMedia';
import { fetchCustomerInfo, subscribeCustomerInfo } from '../services/purchases';
import { useAccess } from '../state/access';
import { useFirstRun } from '../state/firstRun';
import { useSession } from '../state/session';
import {
  changedSettingKeys,
  overlayChanges,
  persistableSettings,
  settingsResets,
  useSettings,
  type SettingsState,
} from '../state/settings';
import { alignSpeechLocale } from '../state/speechLocaleSync';
import { SPEAKING_RATE_KEY, useSpeakingRate } from '../state/speakingRate';
import { toUsageCount, type KeyValueStore } from '../storage/repositories';

const SETTINGS_KEY = 'settings.v1';
export { USAGE_VF_KEY };
// Retrying a failed settings save: 5 s, then doubling up to once a minute.
const SETTINGS_RETRY_FIRST_MS = 5_000;
const SETTINGS_RETRY_MAX_MS = 60_000;

export function useBootstrap(): { ready: boolean; recovered: number } {
  const [ready, setReady] = useState(false);
  const [recovered, setRecovered] = useState(0);

  useEffect(() => {
    let alive = true;
    let unsubscribePurchases = () => {};
    let unsubscribeSettings = () => {};
    let flushSettings = () => {};
    let stopSettingsTimers = () => {};
    // Analytics follow the setting whatever changes it (hydrate, the toggle, Delete all).
    const unsubscribeAnalytics = useSettings.subscribe((s) => setAnalyticsEnabled(s.analyticsEnabled));
    // No provider is configured in any build yet (founder decision): this is a no-op by default.
    const stopAnalyticsTransport = installAnalyticsTransport({
      cfg: { provider: process.env.EXPO_PUBLIC_ANALYTICS_PROVIDER, url: process.env.EXPO_PUBLIC_ANALYTICS_URL },
      app: { version: Constants.expoConfig?.version ?? '0', platform: Platform.OS },
      session: randomUUID(),
      setSink: setAnalyticsSink,
      onBackground: (cb) => {
        const sub = AppState.addEventListener('change', (st) => st === 'background' && cb());
        return () => sub.remove();
      },
      onOptOut: (cb) => useSettings.subscribe((st, prev) => prev.analyticsEnabled && !st.analyticsEnabled && cb()),
    });
    // A pending settings save must not wait for a timer the OS may never run in the background.
    const appStateSub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') flushSettings();
    });
    // Persist settings on change (debounced). A failed write (phone full) keeps the settings dirty
    // and is retried by a backed-off timer and on every flush, so a change made now is not lost at
    // the next launch (onboarding or AI consent reappearing).
    // `loaded` is null when storage could not be read at launch: the first save opens it, puts this
    // session's changes over what is stored (per key) and writes that. Returns a way to say that a
    // key was not changed by the user, so it must not replace the stored value.
    const persistSettings = (loaded: KeyValueStore | null) => {
      let kv = loaded;
      // Only needed until the stored settings are read.
      const touched = new Set<string>();
      const resetsAtStart = settingsResets();
      let applying = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let retryDelay = SETTINGS_RETRY_FIRST_MS;
      // Settings changes made vs. stored: dirty while `stored < changes`.
      let changes = 0;
      let stored = 0;
      // Logged and told once per failure streak: a full disk would otherwise push every other
      // failure out of the log and show the same notice again and again.
      let failing = false;
      const clearTimers = () => {
        if (timer) clearTimeout(timer);
        if (retryTimer) clearTimeout(retryTimer);
        timer = null;
        retryTimer = null;
      };
      const readStored = async (): Promise<KeyValueStore> => {
        const late = (await getRepositories()).kv;
        const saved = await late.get<Partial<SettingsState>>(SETTINGS_KEY, {});
        if (kv) return kv;
        kv = late;
        // After Delete all the settings in memory are the whole truth.
        if (settingsResets() === resetsAtStart) {
          const base = { speechLocale: deviceSpeechLocale(), ...saved };
          base.speechLocale = canonicalSpeechLocale(base.speechLocale);
          applying = true;
          useSettings.getState().hydrate(overlayChanges(base, useSettings.getState(), touched));
          applying = false;
          void alignSpeechLocale(() => alive);
        }
        return late;
      };
      const write = (to: KeyValueStore) => to.set(SETTINGS_KEY, persistableSettings(useSettings.getState()));
      const save = () => {
        clearTimers();
        const upTo = changes;
        (kv ? write(kv) : readStored().then(write)).then(
          () => {
            stored = Math.max(stored, upTo);
            if (stored < changes) return;
            failing = false;
            retryDelay = SETTINGS_RETRY_FIRST_MS;
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = null;
          },
          (e: unknown) => {
            // A newer save already stored this, or the app is gone: nothing to retry.
            if (upTo <= stored || !alive) return;
            if (!failing) {
              failing = true;
              logDiagnostic('storage', 'settings_save_failed', e);
              notify(t('settings.saveFailed'));
            }
            // A pending debounce or retry writes the latest settings anyway.
            if (timer || retryTimer) return;
            retryTimer = setTimeout(save, retryDelay);
            retryDelay = Math.min(retryDelay * 2, SETTINGS_RETRY_MAX_MS);
          },
        );
      };
      flushSettings = () => {
        if (timer || stored < changes) save();
      };
      stopSettingsTimers = clearTimers;
      unsubscribeSettings = useSettings.subscribe((next, prev) => {
        if (applying) return;
        if (!kv) for (const key of changedSettingKeys(next, prev)) touched.add(key);
        changes += 1;
        if (timer) clearTimeout(timer);
        timer = setTimeout(save, 400);
      });
      return (key: string) => {
        if (kv) return;
        touched.delete(key);
        if (touched.size > 0) return;
        stored = changes;
        clearTimers();
      };
    };
    (async () => {
      const locales = getLocales();
      const locale = locales[0];
      setLanguage(preferredUiLanguage(locales.map((l) => l.languageCode)));
      // Layout mirroring follows the UI language; a mismatch is fixed for the next launch, except
      // after an Android language change remounted the root in this runtime: reload JS so its cached
      // direction matches the native layout (otherwise the screen is half mirrored).
      const direction = syncLayoutDirectionOnMount(localeIsRtl(locale));
      if (direction === 'reload') {
        void reloadAppAsync('layout direction changed').catch((e: unknown) =>
          logDiagnostic('js', 'direction_reload_failed', e),
        );
      } else if (direction === 'next-launch' && __DEV__) {
        console.info('layout direction updated; restart the app to apply');
      }
      // Speech defaults to the device language whether or not storage opens (and after Delete all).
      const deviceSpeech = deviceSpeechLocale();
      let repos: Awaited<ReturnType<typeof getRepositories>> | null = null;
      let notAUserChange: ((key: string) => void) | null = null;
      try {
        repos = await getRepositories();
        const r = repos;
        // Independent reads: one round of async SQLite hops instead of three in a row.
        const [saved, vfUsed, speakingRate, overrides, firstRun] = await Promise.all([
          r.kv.get<Partial<SettingsState>>(SETTINGS_KEY, {}),
          r.kv.get(USAGE_VF_KEY, 0),
          r.kv.get<unknown>(SPEAKING_RATE_KEY, null),
          r.kv.get<unknown>(OVERRIDES_KEY, null),
          loadFirstRun(r.kv),
        ]);
        // Device test overrides (diagnostics screen) apply before the first recording.
        useDiagnosticsOverrides.getState().hydrate(overrides);
        const hydrated = { speechLocale: deviceSpeech, ...saved };
        useSettings.getState().hydrate({ ...hydrated, speechLocale: canonicalSpeechLocale(hydrated.speechLocale) });
        setAnalyticsEnabled(useSettings.getState().analyticsEnabled);
        // A corrupt stored counter counts as 0 rather than a string or NaN on the paywall.
        useAccess.getState().setUsage({ voiceFollowSessionsUsed: toUsageCount(vfUsed) });
        useSpeakingRate.getState().hydrate(speakingRate);
        useFirstRun.getState().hydrate(firstRun);

        persistSettings(r.kv);
      } catch (e) {
        if (__DEV__) console.warn('bootstrap storage failed', e);
        logDiagnostic('storage', 'bootstrap_storage_failed', e);
        useSettings.getState().hydrate({ speechLocale: deviceSpeech });
        notAUserChange = persistSettings(null);
      }
      if (alive) setReady(true);
      track({ name: 'app_open' });
      // After first paint: iOS appends the device region to a language without regional variants
      // ("he-US"), which SFSpeechRecognizer rejects; switch to a supported locale of the same
      // language. Only the hydrated value is replaced, never a pick made while the list loaded.
      void alignSpeechLocale(() => alive).then((replaced) => {
        if (replaced) notAUserChange?.('speechLocale');
      });
      // Earlier launches' failures for the diagnostics screen (never blocks start-up).
      void diagnosticsLog.load();
      // Purchases (SDK configure + network/cache) overlap orphan recovery
      // instead of running after it; neither blocks the first screen.
      // Applied as soon as it arrives (not after recovery): a paying user must never see the free tier.
      // Listen before fetching: if the first fetch fails (offline, no cache) and RevenueCat answers a
      // moment later, that update must not be missed while the free tier is applied below.
      try {
        unsubscribePurchases = subscribeCustomerInfo((info) => useAccess.getState().setAccess(deriveAccess(info)));
        if (!alive) unsubscribePurchases();
      } catch (e) {
        if (__DEV__) console.warn('purchases unavailable', e);
      }
      const customerInfo = fetchCustomerInfo().then(
        (info) => {
          if (alive) useAccess.getState().setAccess(deriveAccess(info));
          return { ok: true as const, info };
        },
        (error: unknown) => {
          // RevenueCat answers from its on-device cache when offline, so a failure here means no
          // cache: a fresh install that has bought nothing on this device yet. Apply the free tier
          // (its trial takes included) instead of leaving every limit off for the whole session;
          // the customer-info listener replaces it as soon as RevenueCat answers.
          if (alive && !useAccess.getState().loaded) useAccess.getState().setAccess(FREE_ACCESS);
          return { ok: false as const, error };
        },
      );

      // After first paint, so this no longer delays the first screen. Home reloads its recent takes
      // when setRecoveredTakes publishes the ids below (recoveredTakeIds is in its load deps); the
      // Takes screen does not watch the store: it loads its list fresh each time it gains focus.
      if (repos) {
        const r = repos;
        try {
          // Single-flight + dedupe inside: StrictMode's double effect cannot register a file twice.
          const recoveredIds = await recoverOrphanRecordings({
            knownFileNames: () => r.recordings.knownFileNames(),
            findOrphans: (known) => findOrphanRecordings(known),
            fileExists: (uri) => fileExistsAt(uri),
            videoInfo: (uri) => (PromptlyMedia.isAvailable() ? PromptlyMedia.getVideoInfo(uri) : Promise.resolve(null)),
            fileTime: (uri) => fileTimeMs(uri),
            add: (rec) => r.recordings.add(rec),
          });
          if (alive) setRecovered(recoveredIds.length);
          // Ids, not a count: Home shows only those still there, so a take deleted later (from any
          // screen) leaves the card's count.
          // Not after Delete all: it waits for this run and removes those takes, so the card would
          // offer takes that no longer exist.
          if (recoveredIds.length > 0 && !useSession.getState().dataWiped) useSession.getState().setRecoveredTakes(recoveredIds);
        } catch (e) {
          if (__DEV__) console.warn('orphan recovery failed', e);
          logDiagnostic('storage', 'orphan_recovery_failed', e);
        }
        // F6: a Voice Follow take saved by that recovery, or just before the app closed, is used now.
        try {
          const used = await countSavedVoiceFollowTakes(r);
          if (used !== null) useAccess.getState().setUsage({ voiceFollowSessionsUsed: used });
        } catch (e) {
          logDiagnostic('storage', 'voice_follow_usage_failed', e);
        }
        // Deleted scripts are kept 30 days (undo, restore from a backup), then removed for good.
        void r.scripts
          .purgeDeleted(Date.now() - 30 * 24 * 60 * 60 * 1000)
          .catch((e: unknown) => logDiagnostic('storage', 'purge_deleted_failed', e));
        // Export copies older than a day, and any plain-text scripts backup from an earlier launch.
        try {
          cleanExports(24 * 60 * 60 * 1000);
        } catch (e) {
          if (__DEV__) console.warn('export cleanup failed', e);
          logDiagnostic('storage', 'export_cleanup_failed', e);
        }
        // Partial mux outputs left by an app killed mid-mux (the take keeps its original and WAVs in
        // the recordings directory). Files a mux or Restore sound of this session writes are kept.
        try {
          cleanScratch(10 * 60 * 1000, isRecordingActive);
        } catch (e) {
          if (__DEV__) console.warn('scratch cleanup failed', e);
          logDiagnostic('storage', 'scratch_cleanup_failed', e);
        }
        // Android Voice Follow's raw mic stream (cache/temp_<uuid>.pcm) left by an app killed
        // mid-take. A recorder of this session keeps writing its file, so it is kept.
        try {
          cleanRecognizerPcm(10 * 60 * 1000, isAnyRecordingActive);
        } catch (e) {
          if (__DEV__) console.warn('recognizer audio cleanup failed', e);
          logDiagnostic('storage', 'recognizer_audio_cleanup_failed', e);
        }
      }

      const purchases = await customerInfo;
      // Offline / store unavailable at launch: the listener above still brings a purchase, renewal
      // or expiry later in this session.
      if (!purchases.ok && __DEV__) console.warn('purchases unavailable', purchases.error);
    })();
    return () => {
      alive = false;
      unsubscribePurchases();
      unsubscribeSettings();
      // A change still inside the debounce is written now rather than dropped; a failure after
      // this point is not retried (the app is going away).
      flushSettings();
      stopSettingsTimers();
      unsubscribeAnalytics();
      stopAnalyticsTransport();
      appStateSub.remove();
    };
  }, []);

  return { ready, recovered };
}
