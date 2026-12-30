import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { decorative } from '../components/a11y';
import { Button } from '../components/Button';
import { DelayedLoading } from '../components/DelayedLoading';
import { EmptyState } from '../components/EmptyState';
import { IconButton } from '../components/IconButton';
import { LoadError } from '../components/LoadError';
import { notify } from '../components/notify';
import { Text } from '../components/Text';
import { isUnreadableRecovered } from '../features/recording/unreadableTake';
import { sizeParts, totalBytes } from '../features/takes/takeFiles';
import { useFocusData } from '../hooks/useAsyncData';
import { useSingleFlight } from '../hooks/useSingleFlight';
import { formatClock, formatDateTime, formatDecimal, t } from '../localization/i18n';
import { bidiIsolate, contentTextStyle, flipInRtl } from '../localization/layoutDirection';
import { getRepositories } from '../services/db';
import { deleteRecordingFile, fileSizeAt, recordingFile } from '../services/files';
import { logDiagnostic } from '../services/diagnosticsLog';
import { useSession } from '../state/session';
import type { RecordingSummary } from '../storage/repositories';
import { useTheme } from '../theme/ThemeProvider';
import { radius, readable, spacing } from '../theme/tokens';
import { useReadableGutter } from '../theme/useReadableGutter';

type Colors = ReturnType<typeof useTheme>['colors'];

const openTake = (id: string) => {
  router.push(`/take/${id}`);
};

/** "12.5 MB" in the UI language's unit names and decimal separator ("12,5 MB" in German). */
function formatSize(bytes: number): string {
  const { n, unit } = sizeParts(bytes);
  return t(unit === 'gb' ? 'takes.sizeGb' : unit === 'mb' ? 'takes.sizeMb' : 'takes.sizeKb', { n: formatDecimal(n) });
}

/**
 * B113 storage view: the user deletes a take here, always after confirming (the same question as
 * the take screen). Nothing is ever deleted automatically.
 */
function confirmDelete(item: RecordingSummary, onDeleted: () => void) {
  Alert.alert(t('preview.delete'), t('preview.deleteConfirm'), [
    { text: t('common.cancel'), style: 'cancel' },
    {
      text: t('common.delete'),
      style: 'destructive',
      onPress: async () => {
        try {
          deleteRecordingFile(item.fileName);
          await (await getRepositories()).recordings.remove(item.id);
          // Home, still mounted under this list, stops counting the take before it is uncovered.
          useSession.getState().takesChanged();
        } catch (e) {
          logDiagnostic('storage', 'take_delete_failed', e);
          notify(t('errors.generic'));
        }
        onDeleted();
      },
    },
  ]);
}

/** Memoized row: list re-renders (focus reloads) only touch rows whose recording changed. */
const TakeRow = memo(function TakeRow({
  item,
  colors,
  showScript,
  size,
  onOpen,
  onDeleted,
}: {
  item: RecordingSummary;
  colors: Colors;
  /** Off in a single script's list, where every row has the same script. */
  showScript: boolean;
  /** Bytes, shown in the storage view only (undefined elsewhere). */
  size: number | undefined;
  /** Opens the take; single-flight, so a double tap opens one (auto-playing) take screen. */
  onOpen: (id: string) => void;
  onDeleted: () => void;
}) {
  const when = formatDateTime(item.createdAt);
  const scriptTitle = showScript ? item.scriptTitle : null;
  const sizeText = size === undefined ? null : formatSize(size);
  // A recovered take whose file could not be read has no meaningful length ("0:00"): say it can't be
  // played instead, as the Take screen does.
  const unreadable = isUnreadableRecovered(item);
  const lengthText = unreadable ? t('preview.unplayable') : formatClock(item.durationMs);
  return (
    <View style={styles.rowWrap}>
      <Pressable
        testID="takes-item"
        accessibilityRole="button"
        accessibilityLabel={[
          item.isBest ? t('preview.bestOn') : null,
          scriptTitle,
          when,
          lengthText,
          item.hasCues ? t('takes.captioned') : null,
          item.savedToLibrary ? t('takes.savedToPhotos') : null,
          item.note,
          sizeText,
        ]
          .filter(Boolean)
          .join(', ')}
        onPress={() => onOpen(item.id)}
        style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
      >
        <View {...decorative} style={[styles.thumb, { backgroundColor: colors.surfaceRaised }]}>
          <Ionicons name={unreadable ? 'alert-circle-outline' : 'play'} size={18} color={colors.text} />
        </View>
        <View style={styles.flex}>
          {scriptTitle ? (
            <Text testID="takes-item-script" variant="callout" numberOfLines={1} style={contentTextStyle(scriptTitle)}>
              {scriptTitle}
            </Text>
          ) : null}
          <Text variant={scriptTitle ? 'caption' : 'callout'} muted={!!scriptTitle}>
            {when}
          </Text>
          <Text variant="caption" muted>
            {lengthText}
            {item.hasCues ? ` · ${t('takes.captioned')}` : ''}
            {item.savedToLibrary ? <Text testID="takes-item-saved" variant="caption" muted>{` · ${t('takes.savedToPhotos')}`}</Text> : null}
          </Text>
          {item.note ? (
            <Text testID="takes-item-note" variant="caption" muted numberOfLines={1}>
              {item.note}
            </Text>
          ) : null}
        </View>
        {sizeText ? (
          <Text testID="takes-item-size" variant="caption" muted>
            {sizeText}
          </Text>
        ) : null}
        {item.isBest ? <Ionicons {...decorative} testID="takes-item-best" name="star" size={18} color={colors.primary} /> : null}
        <Ionicons {...decorative} name="chevron-forward" size={18} color={colors.textMuted} style={flipInRtl()} />
      </Pressable>
      {/* A sibling, not inside the row: a button nested in the row's button is unreachable by VoiceOver. */}
      {size !== undefined ? (
        <IconButton
          testID="takes-item-delete"
          icon="trash-outline"
          color={colors.danger}
          label={t('takes.deleteTake', { when })}
          onPress={() => confirmDelete(item, onDeleted)}
        />
      ) : null}
    </View>
  );
});

const keyOf = (r: RecordingSummary) => r.id;

export default function Takes() {
  const { colors } = useTheme();
  const gutter = useReadableGutter();
  const insets = useSafeAreaInsets();
  // From the editor: only that script's takes (B113).
  const { scriptId } = useLocalSearchParams<{ scriptId?: string }>();
  const filter = typeof scriptId === 'string' && scriptId ? scriptId : undefined;
  const [manage, setManage] = useState(false);
  // A note stored after this list loaded (the save on leaving the Take screen) reloads it.
  const takesVersion = useSession((st) => st.takesVersion);
  const { data, error, reload } = useFocusData(async () => {
    try {
      return await (await getRepositories()).recordings.listSummaries(filter ? { scriptId: filter } : {});
    } catch (e) {
      logDiagnostic('storage', 'takes_load_failed', e);
      throw e;
    }
  }, [filter, takesVersion]);
  // File sizes are read only in the storage view (one file-system call per take).
  const sizes = useMemo(() => {
    if (!manage || !data) return null;
    return new Map(data.map((r) => [r.id, fileSizeAt(recordingFile(r.fileName).uri)]));
  }, [manage, data]);
  const once = useSingleFlight();
  // Stable across renders so the memoized rows do not re-render; two take screens would both play.
  const onOpen = useMemo(() => once(openTake, 'open_take'), [once]);
  const renderItem = useCallback(
    ({ item }: { item: RecordingSummary }) => (
      <TakeRow item={item} colors={colors} showScript={!filter} size={sizes?.get(item.id)} onOpen={onOpen} onDeleted={reload} />
    ),
    [colors, filter, sizes, onOpen, reload],
  );
  // A failed read says so (an empty list would look like lost takes); a slow one shows Loading.
  const failed = !!error;
  const list = failed ? [] : (data ?? []);
  const scriptTitle = filter ? list[0]?.scriptTitle : null;
  const header =
    list.length > 0 ? (
      <View style={styles.header}>
        {/* UI copy keeps the UI direction; the title is isolated so its own direction cannot reorder it. */}
        {scriptTitle ? (
          <Text testID="takes-for-script" variant="headline" accessibilityRole="header">
            {t('takes.forScript', { title: bidiIsolate(scriptTitle) })}
          </Text>
        ) : null}
        <View style={styles.headerRow}>
          {sizes ? (
            <Text testID="takes-storage-summary" variant="callout" style={styles.summary}>
              {t('takes.storageSummary', { n: list.length, size: formatSize(totalBytes([...sizes.values()])) })}
            </Text>
          ) : (
            <View style={styles.flex} />
          )}
          <Button
            testID="takes-manage"
            label={t('takes.manage')}
            icon="server-outline"
            variant="ghost"
            // A long label (es 'Gestionar almacenamiento') wraps instead of squeezing the summary.
            style={styles.shrink}
            selected={manage}
            onPress={() => setManage((m) => !m)}
          />
        </View>
        {sizes ? (
          <Text variant="caption" muted>
            {t('takes.storageNote')}
          </Text>
        ) : null}
      </View>
    ) : null;
  return (
    <FlatList
      testID="takes-list"
      style={{ backgroundColor: colors.background }}
      // The list runs to the screen's bottom edge: the last rows clear the navigation bar / home indicator.
      contentContainerStyle={[styles.list, { paddingHorizontal: spacing.lg + gutter, paddingBottom: spacing.lg + insets.bottom }]}
      data={list}
      keyExtractor={keyOf}
      ListHeaderComponent={header ?? undefined}
      ListEmptyComponent={
        failed ? (
          <LoadError testID="takes-load-retry" onRetry={reload} />
        ) : data ? (
          <EmptyState icon="film-outline" title={t('takes.empty')} body={t('takes.emptyBody')} />
        ) : (
          <DelayedLoading />
        )
      }
      renderItem={renderItem}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The count and total stay readable next to the Manage button in long languages.
  summary: { flex: 1, minWidth: 120 },
  shrink: { flexShrink: 1 },
  list: { padding: spacing.lg, gap: spacing.md },
  header: { gap: spacing.xs },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  thumb: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
