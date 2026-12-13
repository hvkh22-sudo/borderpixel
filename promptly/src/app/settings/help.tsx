import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { useState } from 'react';
import { Linking, Platform } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ListRow } from '../../components/ListRow';
import { Screen } from '../../components/Screen';
import { Text } from '../../components/Text';
import { formatDiagnosticsReport } from '../../features/diagnostics/report';
import { LIMITS } from '../../features/monetization/entitlements';
import { supportEmailFacts, supportEmailUrl } from '../../features/support/supportEmail';
import { useAnnounce } from '../../hooks/useAnnounce';
import { strings, t } from '../../localization/i18n';
import { config } from '../../services/config';
import { collectDiagnostics } from '../../services/diagnostics';
import { useSettings } from '../../state/settings';

// FAQ answers may name the free Voice Follow allowance; it comes from LIMITS, never a copy of the number.
const fillFaq = (s: string) => s.replace(/\{n\}/g, String(LIMITS.freeVoiceFollowSessions));

function currentFacts() {
  return supportEmailFacts(
    {
      os: Platform.OS,
      version: Platform.Version,
      isPad: Platform.OS === 'ios' && Platform.isPad,
      constants: Platform.constants as { Release?: string; Manufacturer?: string; Model?: string },
    },
    {
      version: Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null,
      build: Application.nativeBuildVersion ?? null,
    },
  );
}

export default function Help() {
  const speechLocale = useSettings((s) => s.speechLocale);
  const [mailFailed, setMailFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(notice);

  const contact = () => {
    setNotice(null);
    // No mail app set up (common on test devices): show the address to copy instead of doing nothing.
    Linking.openURL(supportEmailUrl(config.supportEmail, currentFacts())).then(
      () => setMailFailed(false),
      () => setMailFailed(true),
    );
  };

  const copy = async (text: () => Promise<string> | string, done: string, failed: string) => {
    // Cleared first so a second copy is announced again.
    setNotice(null);
    try {
      await Clipboard.setStringAsync(await text());
      setNotice(done);
    } catch {
      setNotice(failed);
    }
  };

  // The same sanitized report as the hidden Diagnostics screen, without its test overrides.
  const copyReport = () =>
    void copy(async () => formatDiagnosticsReport(await collectDiagnostics(speechLocale)), t('help.reportCopied'), t('help.reportCopyFailed'));

  return (
    <Screen>
      {strings().help.faq.map((item) => (
        <Card key={item.q}>
          <Text variant="headline" accessibilityRole="header">
            {fillFaq(item.q)}
          </Text>
          <Text muted>{fillFaq(item.a)}</Text>
        </Card>
      ))}
      <ListRow testID="help-copy-report" icon="copy-outline" title={t('help.copyReport')} subtitle={t('help.copyReportHint')} onPress={copyReport} />
      {config.supportEmail ? (
        <>
          <Button testID="help-contact" label={t('help.contact')} icon="mail-outline" onPress={contact} />
          {mailFailed ? (
            <Card testID="help-contact-fallback">
              <Text accessibilityLiveRegion="polite">{t('help.contactFallback')}</Text>
              <Text variant="headline" selectable>
                {config.supportEmail}
              </Text>
              <Button
                testID="help-copy-address"
                label={t('help.copyAddress')}
                icon="copy-outline"
                variant="secondary"
                onPress={() => void copy(() => config.supportEmail, t('help.addressCopied'), t('help.addressCopyFailed'))}
              />
            </Card>
          ) : null}
        </>
      ) : (
        <Text variant="caption" muted center>
          {t('help.contactUnavailable')}
        </Text>
      )}
      {notice ? (
        <Text testID="help-notice" variant="caption" center accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
    </Screen>
  );
}
