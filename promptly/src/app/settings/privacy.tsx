import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, StyleSheet } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ListRow } from '../../components/ListRow';
import { notify } from '../../components/notify';
import { Screen } from '../../components/Screen';
import { Section } from '../../components/Section';
import { Text } from '../../components/Text';
import { aiAvailable } from '../../services/ai';
import { t } from '../../localization/i18n';
import { setAnalyticsEnabled } from '../../services/analytics';
import { resolveAdapter } from '../../services/analyticsTransport';
import { shareScriptsBackup } from '../../services/backupExport';
import { config } from '../../services/config';
import { getRepositories } from '../../services/db';
import { diagnosticsLog, logDiagnostic } from '../../services/diagnosticsLog';
import { useDiagnosticsOverrides } from '../../services/diagnosticsOverrides';
import { deleteRecordingFile, wipeLocalFiles } from '../../services/files';
import { INITIAL_FIRST_RUN } from '../../features/onboarding/firstRun';
import { waitForOrphanRecovery } from '../../features/recording/orphanRecovery';
import { useFirstRun } from '../../state/firstRun';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { alignSpeechLocale } from '../../state/speechLocaleSync';
import { BackupError, backupFileName, collectBackup, importBackup, serializeBackup } from '../../storage/backup';
import { USAGE_KEY_PREFIX } from '../../storage/repositories';
import { pickBackupText } from '../../services/backupImport';
import { appUserId, purchasesAvailable } from '../../services/purchases';
import { useAnnounce } from '../../hooks/useAnnounce';
import { spacing } from '../../theme/tokens';
import { randomUUID } from 'expo-crypto';
import { useSpeakingRate } from '../../state/speakingRate';

/** True when this build has an analytics provider the transport can send to. */
function analyticsConfigured(): boolean {
  return resolveAdapter({ provider: process.env.EXPO_PUBLIC_ANALYTICS_PROVIDER, url: process.env.EXPO_PUBLIC_ANALYTICS_URL }) !== null;
}

export default function Privacy() {
  const analyticsEnabled = useSettings((s) => s.analyticsEnabled);
  const exporting = useRef(false);
  // In the session store, not this screen: an import outlives a Privacy that was left, and a Privacy
  // opened again meanwhile must still hold Delete all. getState() answers a second tap at once.
  const importBusy = useSession((s) => s.backupImporting);
  // Set while Delete all runs: an import then would write rows into the storage being wiped.
  const deletingRef = useRef(false);
  // Anonymous RevenueCat id: purchases and (when AI is on) server-side AI counters are linked to it,
  // so a user can quote it when asking support for deletion.
  const [purchaseId, setPurchaseId] = useState<string | null>(null);
  const [idNotice, setIdNotice] = useState<string | null>(null);
  useAnnounce(idNotice);

  useEffect(() => {
    if (!purchasesAvailable()) return;
    let alive = true;
    appUserId()
      .then((id) => {
        if (alive) setPurchaseId(id);
      })
      // No id, no row: nothing to quote, nothing to show.
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const copyPurchaseId = async () => {
    if (!purchaseId) return;
    // Cleared first so a second copy is announced again.
    setIdNotice(null);
    try {
      await Clipboard.setStringAsync(purchaseId);
      setIdNotice(t('privacy.purchaseIdCopied'));
    } catch {
      setIdNotice(t('privacy.purchaseIdCopyFailed'));
    }
  };

  const exportScripts = async () => {
    // Delete all is wiping what the export would read and share.
    if (exporting.current || deletingRef.current) return;
    exporting.current = true;
    try {
      const data = await collectBackup(await getRepositories());
      if (deletingRef.current) return;
      if (data.scripts.length === 0) {
        notify(t('privacy.exportEmpty'));
        return;
      }
      const now = new Date();
      const result = await shareScriptsBackup(serializeBackup(data, now.getTime()), backupFileName(now), t('privacy.exportDialogTitle'));
      if (result === 'unavailable') notify(t('privacy.shareUnavailable'));
    } catch (e) {
      logDiagnostic('export', 'backup_export_failed', e);
      notify(t('privacy.exportFailed'));
    } finally {
      exporting.current = false;
    }
  };

  const importScripts = async () => {
    // A second tap while the picker opens would start another pick, which the picker refuses.
    const session = useSession.getState();
    if (session.backupImporting || deletingRef.current) return;
    session.setBackupImporting(true);
    try {
      const text = await pickBackupText();
      if (text == null || deletingRef.current) return;
      const r = await importBackup(await getRepositories(), text, randomUUID);
      // Home and the Library reload on this, also when the import ends after the user left Privacy.
      if (r.scriptsAdded + r.foldersAdded + r.versionsAdded > 0) useSession.getState().scriptsChanged();
      // Versions can be added to scripts that were skipped as already present: that is not "nothing".
      notify(
        r.scriptsAdded + r.foldersAdded > 0
          ? t('privacy.importDone', { scripts: r.scriptsAdded, folders: r.foldersAdded })
          : r.versionsAdded > 0
            ? t('privacy.importVersionsOnly', { n: r.versionsAdded })
            : t('privacy.importNothing'),
      );
    } catch (e) {
      if (!(e instanceof BackupError)) logDiagnostic('storage', 'backup_import_failed', e);
      notify(e instanceof BackupError ? t(e.code === 'too_large' ? 'privacy.importTooLarge' : 'privacy.importInvalid') : t('errors.generic'));
    } finally {
      useSession.getState().setBackupImporting(false);
    }
  };

  // While Delete all runs, this screen holds Back (button, gesture, Android key): reaching Home before
  // it ends would leave dismissTo('/') nothing to remove, so Home would show what is being deleted.
  const [deleting, setDeleting] = useState(false);
  const allowLeaving = usePreventRemove(deleting);

  const deleteAll = () =>
    Alert.alert(t('privacy.deleteAll'), t('privacy.deleteAllConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          // A running import holds a write transaction: Delete all would fail part way through,
          // with a take's file deleted but not its row.
          if (useSession.getState().backupImporting) return;
          deletingRef.current = true;
          setDeleting(true);
          try {
            await deleteAllData();
          } catch (e) {
            logDiagnostic('storage', 'delete_all_failed', e);
            notify(t('errors.generic'));
            return;
          } finally {
            deletingRef.current = false;
            setDeleting(false);
          }
          notify(t('privacy.deleted'));
          allowLeaving();
          // Back to the Home under Settings, not a new Home on top: Back would otherwise show
          // Settings and the old Home, which can still list the deleted scripts.
          // Editors lower in the stack must not hold the way back to save into the deleted rows:
          // their leave guards read this flag, set before dismissTo asks them (Home clears it).
          useSession.getState().markDataWiped();
          router.dismissTo('/');
        },
      },
    ]);

  const deleteAllData = async () => {
    const repos = await getRepositories();
    // A launch orphan recovery still running would otherwise register takes after the rows and
    // files below are gone. Wait for it, then delete what it registered with the rest.
    await waitForOrphanRecovery();
    for (const r of await repos.recordings.list()) {
      try {
        deleteRecordingFile(r.fileName);
      } catch {
        // The row goes anyway; wipeLocalFiles below retries every file.
      }
      await repos.recordings.remove(r.id);
    }
    for (const s of await repos.scripts.list()) await repos.scripts.remove(s.id);
    await repos.scripts.purgeDeleted(Number.MAX_SAFE_INTEGER);
    await repos.folders.clearAll();
    // Free-tier usage counters survive, otherwise deleting data would reset the free Voice Follow trial.
    await repos.kv.clearAllExcept([USAGE_KEY_PREFIX]);
    useSettings.getState().reset();
    // reset() takes the device's language tag again; on iOS it may need the supported region.
    void alignSpeechLocale();
    useSpeakingRate.getState().reset();
    // In-memory copies of the KV rows just deleted: otherwise this session keeps using them
    // and writes them (or only their later changes) back.
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    useDiagnosticsOverrides.getState().hydrate(null);
    // The recovered takes were just deleted: Home must not offer them.
    useSession.getState().dismissRecovered();
    await diagnosticsLog.clear();
    // Files without a row (export copies, imported backups, leftovers of an interrupted take)
    // are personal data too; a leftover take would otherwise come back as "recovered".
    const filesLeft = wipeLocalFiles();
    // The rows are gone, but their text can still be read in freed pages and old WAL frames of
    // promptly.db until it is compacted. Best effort: the deletion itself already succeeded.
    try {
      await repos.compact();
    } catch (e) {
      logDiagnostic('storage', 'db_compact_failed', e);
    }
    if (filesLeft > 0) throw new Error('some files could not be deleted');
  };

  return (
    <Screen>
      <Card>
        <Text>{t('privacy.localFirst')}</Text>
        {/* Only in builds where the AI service works: no description of a feature the user can't find. */}
        {aiAvailable() ? <Text muted>{t('privacy.ai')}</Text> : null}
        <Text muted>{t('privacy.speech')}</Text>
      </Card>
      <Section>
        {/* Only when an analytics provider is configured (same config as useBootstrap): with none,
            the toggle would do nothing and the App Privacy answers say no usage data is collected. */}
        {analyticsConfigured() ? (
          <ListRow
            title={t('privacy.analytics')}
            subtitle={t('privacy.analyticsHint')}
            toggle={{
              value: analyticsEnabled,
              onChange: (v) => {
                useSettings.getState().set({ analyticsEnabled: v });
                setAnalyticsEnabled(v);
              },
            }}
          />
        ) : null}
        {config.privacyUrl ? <ListRow title={t('privacy.policy')} onPress={() => Linking.openURL(config.privacyUrl)} /> : null}
      </Section>
      <Section>
        <ListRow
          title={t('privacy.exportScripts')}
          subtitle={t('privacy.exportHint')}
          icon="share-outline"
          disabled={deleting}
          onPress={() => void exportScripts()}
        />
        <ListRow testID="privacy-import-scripts" title={t('privacy.importScripts')} subtitle={t('privacy.importHint')} icon="download-outline" onPress={() => void importScripts()} />
      </Section>
      {purchaseId ? (
        <Section>
          <ListRow testID="privacy-purchase-id" title={t('privacy.purchaseId')} subtitle={purchaseId} icon="copy-outline" onPress={() => void copyPurchaseId()} />
          <Text variant="caption" muted style={styles.hint}>
            {t('privacy.purchaseIdHint')}
          </Text>
          {idNotice ? (
            <Text testID="privacy-purchase-id-notice" variant="caption" style={styles.hint} accessibilityLiveRegion="polite">
              {idNotice}
            </Text>
          ) : null}
        </Section>
      ) : null}
      <Button label={t('privacy.deleteAll')} variant="danger" icon="trash-outline" loading={deleting || importBusy} onPress={deleteAll} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { paddingBottom: spacing.sm },
});
