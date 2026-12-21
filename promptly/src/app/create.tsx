import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { decorative } from '../components/a11y';
import { Button } from '../components/Button';
import { useAnnounce } from '../hooks/useAnnounce';
import { useSingleFlight } from '../hooks/useSingleFlight';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { deriveTitle } from '../storage/repositories';
import { t } from '../localization/i18n';
import { track } from '../services/analytics';
import { getRepositories } from '../services/db';
import { useFirstRun } from '../state/firstRun';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing } from '../theme/tokens';
import { aiAvailable } from '../services/ai';
import { readClipboardText } from '../services/clipboard';
import { pickScriptFile } from '../services/scriptFileImport';

export default function Create() {
  const { colors } = useTheme();
  const [message, setMessage] = useState<string | null>(null);
  /** iOS would not let the app read the clipboard: the message offers Settings. */
  const [pasteDenied, setPasteDenied] = useState(false);
  // VoiceOver ignores the message's live region.
  useAnnounce(message);
  // A double tap must not create two scripts.
  const once = useSingleFlight();

  const createAndOpen = async (body: string, source: 'blank' | 'paste' | 'file', title?: string | null) => {
    const repos = await getRepositories();
    const s = await repos.scripts.create({ title: title || deriveTitle(body, t('common.untitled')), body });
    track({ name: 'script_created', source });
    // A blank script counts once the editor saves text into it: an untouched one is discarded (B100).
    if (body.trim()) useFirstRun.getState().complete('firstScriptCreated');
    router.replace(`/scripts/${s.id}`);
  };

  const paste = async () => {
    // Cleared first so a repeated failure is announced again.
    setMessage(null);
    setPasteDenied(false);
    const read = await readClipboardText();
    if (read.kind !== 'text') {
      setPasteDenied(read.kind === 'denied');
      setMessage(t(read.kind === 'denied' ? 'create.clipboardDenied' : 'create.clipboardEmpty'));
      return;
    }
    await createAndOpen(read.text.trim(), 'paste');
  };

  const importFile = async () => {
    setMessage(null);
    setPasteDenied(false);
    let result;
    try {
      result = await pickScriptFile();
    } catch {
      setMessage(t('create.fileFailed'));
      return;
    }
    if (!result) return;
    if (!result.ok) {
      setMessage(t(result.error === 'empty' ? 'create.fileEmpty' : result.error === 'tooLarge' ? 'create.fileTooLarge' : 'create.fileNotText'));
      return;
    }
    await createAndOpen(result.body, 'file', result.title);
  };

  const options = [
    { testID: 'create-paste', icon: 'clipboard-outline', title: t('create.paste'), hint: t('create.pasteHint'), onPress: once(paste, 'create_from_paste') },
    { testID: 'create-file', icon: 'document-text-outline', title: t('create.file'), hint: t('create.fileHint'), onPress: once(importFile, 'import_file') },
    { testID: 'create-template', icon: 'albums-outline', title: t('create.template'), hint: t('create.templateHint'), onPress: once(() => router.replace('/templates'), 'open_templates') },
    { testID: 'create-blank', icon: 'create-outline', title: t('create.blank'), hint: '', onPress: once(() => createAndOpen('', 'blank'), 'create_script') },
    // Offered only in builds with the AI service (App Review: no features that say "not available").
    ...(aiAvailable()
      ? [{ testID: 'create-ai', icon: 'sparkles-outline' as const, title: t('create.ai'), hint: t('create.aiHint'), onPress: once(() => router.replace('/studio?tool=generate'), 'open_studio') }]
      : []),
  ] as const;

  return (
    <Screen>
      {/* Own title instead of the native sheet header, which on iOS overlapped the first option. */}
      <Text variant="headline" accessibilityRole="header" center>
        {t('create.title')}
      </Text>
      {options.map((o) => (
        <Pressable
          key={o.title}
          testID={o.testID}
          accessibilityRole="button"
          accessibilityLabel={o.title}
          accessibilityHint={o.hint || undefined}
          onPress={o.onPress}
          style={({ pressed }) => [styles.option, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
        >
          <View {...decorative} style={[styles.icon, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name={o.icon} size={22} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <Text variant="headline">{o.title}</Text>
            {o.hint ? (
              <Text variant="caption" muted>
                {o.hint}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
      {message ? (
        <Text muted center accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {message && pasteDenied ? (
        <Button testID="create-open-settings" label={t('common.openSettings')} variant="secondary" onPress={() => void Linking.openSettings()} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
