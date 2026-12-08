import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { memo, useCallback } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { decorative } from '../components/a11y';
import { EmptyState } from '../components/EmptyState';
import { Text } from '../components/Text';
import { useFocusData } from '../hooks/useAsyncData';
import { formatClock, t } from '../localization/i18n';
import { flipInRtl } from '../localization/layoutDirection';
import { getRepositories } from '../services/db';
import type { RecordingSummary } from '../storage/repositories';
import { useTheme } from '../theme/ThemeProvider';
import { radius, readable, spacing } from '../theme/tokens';

type Colors = ReturnType<typeof useTheme>['colors'];

const openTake = (id: string) => router.push(`/take/${id}`);

/** Memoized row: list re-renders (focus reloads) only touch rows whose recording changed. */
const TakeRow = memo(function TakeRow({ item, colors }: { item: RecordingSummary; colors: Colors }) {
  const when = new Date(item.createdAt).toLocaleString();
  return (
    <Pressable
      testID="takes-item"
      accessibilityRole="button"
      accessibilityLabel={[item.isBest ? t('preview.bestOn') : null, when, formatClock(item.durationMs), item.hasCues ? t('takes.captioned') : null, item.note].filter(Boolean).join(', ')}
      onPress={() => openTake(item.id)}
      style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
    >
      <View {...decorative} style={[styles.thumb, { backgroundColor: colors.surfaceRaised }]}>
        <Ionicons name="play" size={18} color={colors.text} />
      </View>
      <View style={styles.flex}>
        <Text variant="callout">{when}</Text>
        <Text variant="caption" muted>
          {formatClock(item.durationMs)}
          {item.hasCues ? ` · ${t('takes.captioned')}` : ''}
        </Text>
        {item.note ? (
          <Text testID="takes-item-note" variant="caption" muted numberOfLines={1}>
            {item.note}
          </Text>
        ) : null}
      </View>
      {item.isBest ? <Ionicons {...decorative} testID="takes-item-best" name="star" size={18} color={colors.primary} /> : null}
      <Ionicons {...decorative} name="chevron-forward" size={18} color={colors.textMuted} style={flipInRtl()} />
    </Pressable>
  );
});

const keyOf = (r: RecordingSummary) => r.id;

export default function Takes() {
  const { colors } = useTheme();
  const { data } = useFocusData(async () => (await getRepositories()).recordings.listSummaries());
  const renderItem = useCallback(({ item }: { item: RecordingSummary }) => <TakeRow item={item} colors={colors} />, [colors]);
  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.list}
      data={data ?? []}
      keyExtractor={keyOf}
      ListEmptyComponent={data ? <EmptyState icon="film-outline" title={t('takes.empty')} body={t('takes.emptyBody')} /> : undefined}
      renderItem={renderItem}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: spacing.lg, gap: spacing.md, ...readable },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  thumb: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
