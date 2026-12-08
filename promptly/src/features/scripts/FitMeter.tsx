import { StyleSheet, View } from 'react-native';

import { Text } from '../../components/Text';
import { t } from '../../localization/i18n';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing } from '../../theme/tokens';
import { fitReport, type FitState } from './fit';

const MARK: Record<FitState, string> = { fits: '✓', tight: '~', over: '✕' };

/** Editor: which short-video lengths the script fits at the creator's pace (fit.ts). */
export function FitMeter({ seconds }: { seconds: number }) {
  const { colors } = useTheme();
  const report = fitReport(seconds);
  const summary =
    report.best != null ? t('editor.fitSummary', { target: report.best, spare: Math.round(report.marginSec) }) : t('editor.fitOver', { over: Math.round(report.marginSec) });
  const tone: Record<FitState, { bg: string; fg: string; border: string }> = {
    fits: { bg: colors.primarySoft, fg: colors.primaryText, border: colors.primarySoft },
    tight: { bg: 'transparent', fg: colors.warning, border: colors.warning },
    over: { bg: 'transparent', fg: colors.textMuted, border: colors.border },
  };
  return (
    <View testID="editor-fit" style={styles.row} accessible accessibilityLabel={summary}>
      {report.targets.map(({ target, state }) => (
        <View key={target} testID={`editor-fit-${target}-${state}`} style={[styles.pill, { backgroundColor: tone[state].bg, borderColor: tone[state].border }]}>
          <Text variant="caption" color={tone[state].fg}>
            {`${MARK[state]} ${t('common.seconds', { n: target })}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pill: { borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
});
