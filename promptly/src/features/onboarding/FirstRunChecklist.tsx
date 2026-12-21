import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { decorative } from '../../components/a11y';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Text } from '../../components/Text';
import { announce } from '../../hooks/useAnnounce';
import { t, type TKey } from '../../localization/i18n';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { CHECKLIST_STEPS, type ChecklistStep, type ChecklistView } from './firstRun';

const STEP_LABEL: Record<ChecklistStep, TKey> = {
  write: 'firstRun.stepWrite',
  record: 'firstRun.stepRecord',
  export: 'firstRun.stepExport',
};
const STEP_ACTION: Record<ChecklistStep, TKey> = {
  write: 'firstRun.actionWrite',
  record: 'firstRun.actionRecord',
  export: 'firstRun.actionExport',
};

/** Above this text scale three side-by-side steps no longer fit, so they stack. */
const STACK_FONT_SCALE = 1.3;

interface Props {
  view: ChecklistView;
  /**
   * Whether the screen showing the card is focused. Home stays mounted under the Take screen, which
   * marks the first take: announcing then would cut off that screen's own VoiceOver warning.
   */
  focused: boolean;
  onAction: (step: ChecklistStep) => void;
  onHide: () => void;
}

/** Compact, skippable 3-step card on Home until the first export. One primary action. */
export function FirstRunChecklist({ view, focused, onAction, onHide }: Props) {
  const { colors } = useTheme();
  const stacked = useWindowDimensions().fontScale > STACK_FONT_SCALE;
  const title = view.celebrate ? t('firstRun.celebrateTitle') : t('firstRun.checklistTitle');
  // Subtle, one-time celebration (iOS; live region on Android): announced on the first focused render
  // that shows it, so a switch made while Home was covered waits for Home to come back, and later
  // returns to Home do not repeat it (the flag stays set until the first export).
  const announced = useRef(false);
  useEffect(() => {
    if (!view.celebrate) {
      announced.current = false;
      return;
    }
    if (!focused || announced.current) return;
    announced.current = true;
    announce(title);
  }, [view.celebrate, focused, title]);
  return (
    <Card testID="first-run-checklist">
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text variant="headline" accessibilityRole="header" accessibilityLiveRegion={view.celebrate ? 'polite' : 'none'}>
            {title}
          </Text>
          {view.celebrate ? (
            <Text variant="caption" muted>
              {t('firstRun.celebrateBody')}
            </Text>
          ) : null}
        </View>
        <Button testID="first-run-hide" label={t('firstRun.hide')} variant="ghost" onPress={onHide} accessibilityHint={t('firstRun.hideLabel')} style={styles.hide} />
      </View>
      <View accessibilityRole="list" accessibilityLabel={t('firstRun.checklistLabel')} style={stacked ? styles.stepsStacked : styles.steps}>
        {CHECKLIST_STEPS.map((step, i) => {
          const done = view.done[step];
          const current = step === view.current;
          const label = t(STEP_LABEL[step]);
          const state = done ? t('firstRun.stepDone') : current ? t('firstRun.stepCurrent') : '';
          return (
            <View
              key={step}
              testID={`first-run-step-${step}`}
              accessible
              accessibilityLabel={[t('firstRun.stepOf', { n: i + 1, step: label }), state].filter(Boolean).join(', ')}
              accessibilityState={{ checked: done, selected: current }}
              style={[styles.step, stacked ? styles.stepStacked : styles.stepColumn, current && { backgroundColor: colors.primarySoft }]}
            >
              <View
                {...decorative}
                style={[
                  styles.badge,
                  { borderColor: done || current ? colors.primary : colors.border, backgroundColor: done ? colors.primary : 'transparent' },
                ]}
              >
                {done ? (
                  <Ionicons name="checkmark" size={14} color={colors.onPrimary} />
                ) : (
                  // The digit sits in a fixed circle; the step label carries the large text.
                  <Text variant="caption" maxFontSizeMultiplier={1.2} color={current ? colors.primaryText : colors.textMuted}>
                    {i + 1}
                  </Text>
                )}
              </View>
              <Text
                variant="caption"
                color={current ? colors.text : colors.textMuted}
                style={[stacked ? styles.flex : styles.columnLabel, current && styles.currentLabel]}
                numberOfLines={stacked ? undefined : 2}
              >
                {label}
              </Text>
            </View>
          );
        })}
      </View>
      <Button testID="first-run-action" label={t(STEP_ACTION[view.current])} onPress={() => onAction(view.current)} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  hide: { paddingHorizontal: spacing.md },
  steps: { flexDirection: 'row', gap: spacing.xs },
  stepsStacked: { gap: spacing.xs },
  step: { alignItems: 'center', gap: spacing.xs, padding: spacing.xs, borderRadius: 10 },
  // Three steps share one row: a badge beside the label left it about 62 px on a 360 dp phone, so
  // longer labels (German 'Schreiben oder einfügen') broke mid-word. The badge sits above instead and
  // the label gets the full step width.
  stepColumn: { flex: 1, flexDirection: 'column' },
  // Stacked steps are full-width rows (badge beside the label); flex: 1 in a column with auto height
  // would collapse the row.
  stepStacked: { flex: 0, flexDirection: 'row' },
  // flex: 1 in a column would grow the label vertically; stretch gives it the step's full width.
  columnLabel: { alignSelf: 'stretch', textAlign: 'center' },
  currentLabel: { fontWeight: '700' },
  badge: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
