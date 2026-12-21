import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';

import { ListRow } from '../../components/ListRow';
import { Screen } from '../../components/Screen';
import { Section } from '../../components/Section';
import { Segmented } from '../../components/Segmented';
import { Text } from '../../components/Text';
import { announce } from '../../hooks/useAnnounce';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { createTapUnlock, markDiagnosticsUnlocked } from '../../features/diagnostics/tapUnlock';
import { canonicalSpeechLocale, deviceSpeechLocale, speechLocaleName, speechLocaleOptions, supportedSpeechLocale } from '../../features/settings/speechLocales';
import { currentLanguage, t } from '../../localization/i18n';
import { PromptlyMedia } from '../../services/nativeMedia';
import { recognizerLocales } from '../../services/speechEngine';
import { DEFAULT_PROMPTER, useSettings, type Appearance } from '../../state/settings';
import { useAccess } from '../../state/access';
import { spacing } from '../../theme/tokens';

/**
 * Reset teleprompter asks first (it drops every reading setting at once) and says when it is done:
 * the row itself does not change, so without an announcement nothing tells a screen reader it worked.
 * There is no visible status text to carry a live region, so the announcement goes to both platforms.
 */
function confirmResetPrompter() {
  Alert.alert(t('settings.resetPrompter'), t('settings.resetPrompterConfirm'), [
    { text: t('common.cancel'), style: 'cancel' },
    {
      text: t('settings.resetPrompterAction'),
      style: 'destructive',
      onPress: () => {
        useSettings.getState().setPrompter(DEFAULT_PROMPTER);
        announce(t('settings.resetPrompterDone'), 'all');
      },
    },
  ]);
}

export default function Settings() {
  const appearance = useSettings((s) => s.appearance);
  const speechLocale = useSettings((s) => s.speechLocale);
  const access = useAccess((s) => s.access);
  const remoteEnabled = useSettings((s) => s.remoteEnabled);
  const remoteRecordToggle = useSettings((s) => s.remoteRecordToggle);
  const set = useSettings.getState().set;
  const [tapUnlock] = useState(() => createTapUnlock());
  // One page at a time: a double tap (or a tap on a second row while the first page slides in) must not stack screens.
  const once = useSingleFlight();
  const openDiagnostics = once(() => router.push('/settings/diagnostics'), 'open_diagnostics');
  // The recognizer's locales (iOS; [] on Android or when unknown): rows and picks are mapped onto
  // them, so the list never offers, and a tap never stores, a locale iOS rejects ("he-US").
  const [supported, setSupported] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void recognizerLocales().then((list) => {
      if (!alive || list.length === 0) return;
      setSupported(list);
      // A tap made before the list arrived (or an older stored value) may hold a locale iOS rejects:
      // map it now, so the row shown as selected is what the recognizer gets.
      const current = useSettings.getState().speechLocale;
      const next = supportedSpeechLocale(current, list);
      if (next !== current) useSettings.getState().set({ speechLocale: next });
    });
    return () => {
      alive = false;
    };
  }, []);
  const selectedSpeech = supportedSpeechLocale(canonicalSpeechLocale(speechLocale), supported);

  return (
    <Screen>
      <Section title={t('settings.appearance')}>
        <Segmented<Appearance>
          accessibilityLabel={t('settings.appearance')}
          value={appearance}
          onChange={(v) => set({ appearance: v })}
          options={[
            { value: 'system', label: t('settings.system'), testID: 'appearance-system' },
            { value: 'light', label: t('settings.light'), testID: 'appearance-light' },
            { value: 'dark', label: t('settings.dark'), testID: 'appearance-dark' },
          ]}
        />
      </Section>
      <Section title={t('settings.speechLanguage')}>
        {speechLocaleOptions(speechLocale, currentLanguage(), deviceSpeechLocale(), supported).map((l) => (
          <ListRow key={l} testID={`settings-speech-${l}`} title={speechLocaleName(l)} selected={l === selectedSpeech} onPress={() => set({ speechLocale: supportedSpeechLocale(l, supported) })} />
        ))}
      </Section>
      <Section title={t('settings.remote')}>
        <ListRow
          testID="settings-remote-enabled"
          title={t('settings.remoteEnabled')}
          subtitle={t('settings.remoteEnabledHint')}
          toggle={{ value: remoteEnabled, onChange: (v) => set({ remoteEnabled: v }) }}
        />
        {remoteEnabled ? (
          <ListRow
            testID="settings-remote-record"
            title={t('settings.remoteRecord')}
            subtitle={t('settings.remoteRecordHint')}
            toggle={{ value: remoteRecordToggle, onChange: (v) => set({ remoteRecordToggle: v }) }}
          />
        ) : null}
        <Text variant="caption" muted style={styles.remoteNote}>
          {PromptlyMedia.remoteKeysAvailable() ? t('settings.remoteSupported') : t('settings.remoteUnavailable')}
        </Text>
      </Section>
      <Section>
        <ListRow testID="settings-subscription" icon="card-outline" title={t('settings.subscription')} value={access.isPro ? (access.source === 'lifetime' ? t('subscription.lifetime') : t('subscription.pro')) : t('subscription.free')} onPress={once(() => router.push('/settings/subscription'), 'open_subscription')} />
        <ListRow testID="settings-privacy" icon="shield-checkmark-outline" title={t('settings.privacy')} onPress={once(() => router.push('/settings/privacy'), 'open_privacy')} />
        <ListRow testID="settings-help" icon="help-circle-outline" title={t('settings.help')} onPress={once(() => router.push('/settings/help'), 'open_help')} />
        <ListRow testID="settings-licenses" icon="document-text-outline" title={t('settings.licenses')} onPress={once(() => router.push('/settings/licenses'), 'open_licenses')} />
        <ListRow testID="settings-reset-prompter" icon="refresh-outline" title={t('settings.resetPrompter')} onPress={confirmResetPrompter} />
      </Section>
      {/* Hidden entry to the diagnostics screen for device testing: tap 5 times. */}
      <Text testID="settings-version" variant="caption" muted center onPress={() => tapUnlock(Date.now()) && (markDiagnosticsUnlocked(), openDiagnostics())}>
        {t('settings.version', { v: Constants.expoConfig?.version ?? '—' })}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  remoteNote: { paddingVertical: spacing.sm },
});
