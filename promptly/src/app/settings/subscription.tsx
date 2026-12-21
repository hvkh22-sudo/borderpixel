import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Screen } from '../../components/Screen';
import { Text } from '../../components/Text';
import { deriveAccess, LIMITS } from '../../features/monetization/entitlements';
import { useAnnounce } from '../../hooks/useAnnounce';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { formatDate, t } from '../../localization/i18n';
import { aiAvailable } from '../../services/ai';
import { track } from '../../services/analytics';
import { support } from '../../services/deviceSupport';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { openManageSubscriptions, restore } from '../../services/purchases';
import { useAccess } from '../../state/access';
import { useTheme } from '../../theme/ThemeProvider';
import { recognizerSettled, useRecheckUntil } from '../../hooks/useRecheckUntil';

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const voiceFollowSettled = () => recognizerSettled(support.voiceFollow());

export default function Subscription() {
  const { colors } = useTheme();
  useRecheckUntil(voiceFollowSettled);
  const access = useAccess((s) => s.access);
  const used = useAccess((s) => s.usage.voiceFollowSessionsUsed);
  const loaded = useAccess((s) => s.loaded);
  const [busy, setBusy] = useState(false);
  // One paywall per tap on Upgrade.
  const once = useSingleFlight();
  const [message, setMessage] = useState<string | null>(null);
  useAnnounce(message);
  const date = access.expiresAt ? formatDate(Date.parse(access.expiresAt)) : null;

  // Free users see what is left of the Voice Follow trial (only where Voice Follow can run at all).
  // Not before purchases have loaded: until then a Pro user still looks free.
  const total = LIMITS.freeVoiceFollowSessions;
  const left = Math.max(0, Math.min(total, total - used));
  const showFreeTakes = loaded && !access.isPro && support.voiceFollow().ok;
  // Pro unlocks nothing on a device without Voice Follow while AI is off: nothing to sell here.
  const proUsefulHere = support.voiceFollow().ok || aiAvailable();
  // A Lifetime owner whose earlier subscription still renews keeps the way to cancel it.
  const showManage = access.source === 'subscription' || access.subscriptionStillRenews === true;

  const manage = async () => {
    setMessage(null);
    try {
      await openManageSubscriptions();
    } catch (e) {
      logDiagnostic('purchase', 'manage_failed', e);
      setMessage(t('subscription.manageFailed'));
    }
  };

  // After a reinstall Pro is only back once restored; offered here so nobody has to find it in the paywall.
  const doRestore = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const info = await restore();
      // null: purchases are not set up in this build or on this device. "Nothing found" would mislead.
      if (!info) {
        setMessage(t('paywall.restoreUnavailable'));
        return;
      }
      const a = deriveAccess(info);
      useAccess.getState().setAccess(a);
      if (a.isPro) useAccess.getState().markProGranted();
      track({ name: 'purchase_restored', found: a.isPro });
      setMessage(a.isPro ? t('paywall.restored') : t('paywall.nothingToRestore'));
    } catch (e) {
      logDiagnostic('purchase', 'restore_failed', e);
      setMessage(t('paywall.restoreUnavailable'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Text variant="title">
          {access.source === 'lifetime' ? t('subscription.lifetime') : access.isPro ? t('subscription.pro') : t('subscription.free')}
        </Text>
        {access.source === 'subscription' && date ? (
          <Text muted>{access.willRenew ? t('subscription.renews', { date }) : t('subscription.expires', { date })}</Text>
        ) : null}
        {access.billingIssue ? <Text color={colors.warning}>{t('subscription.billingIssue')}</Text> : null}
        {access.source === 'lifetime' && access.subscriptionStillRenews ? (
          <Text testID="subscription-still-renews" color={colors.warning}>
            {t('subscription.stillRenews')}
          </Text>
        ) : null}
        {showFreeTakes ? (
          <Text testID="subscription-free-takes" muted>
            {left > 0 ? t('subscription.freeTakesLeft', { n: left, total }) : t('subscription.freeTakesUsed', { total })}
          </Text>
        ) : null}
      </Card>
      {showManage ? <Button testID="subscription-manage" label={t('subscription.manage')} variant="secondary" onPress={() => void manage()} /> : null}
      {access.source !== 'lifetime' && proUsefulHere ? (
        <Button testID="subscription-upgrade" label={t('subscription.upgrade')} onPress={once(() => router.push('/paywall'), 'open_paywall')} />
      ) : null}
      {access.source !== 'lifetime' ? (
        <Button testID="subscription-restore" label={t('paywall.restore')} variant="ghost" onPress={() => void doRestore()} loading={busy} disabled={busy} />
      ) : null}
      {message ? (
        <Text testID="subscription-message" center accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
    </Screen>
  );
}
