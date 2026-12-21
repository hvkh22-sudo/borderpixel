import { Platform, StyleSheet, View } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';
import { spacing } from '../theme/tokens';
import { IconButton } from './IconButton';
import { Text } from './Text';

interface Props {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  hint?: string;
}

/**
 * TalkBack only offers its adjust gestures (scroll forward/backward) when 'increment'/'decrement' are listed;
 * the 'adjustable' role alone does not add them. VoiceOver's swipe up/down needs only onAccessibilityAction,
 * and every listed action would also show in its Actions rotor under the raw English name, so iOS lists none.
 */
const adjustActions = () => (Platform.OS === 'android' ? [{ name: 'increment' }, { name: 'decrement' }] : undefined);

/** Accessible +/- control (works with VoiceOver/TalkBack adjustable actions). */
export function Stepper({ label, value, display, min, max, step, onChange, hint }: Props) {
  const { colors } = useTheme();
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const dec = () => onChange(round(Math.max(min, value - step)));
  const inc = () => onChange(round(Math.min(max, value + step)));
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityValue={{ text: display }}
      accessibilityActions={adjustActions()}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'increment' ? inc() : dec())}
    >
      <View style={styles.text}>
        <Text variant="callout">{label}</Text>
        {hint ? (
          <Text variant="caption" muted>
            {hint}
          </Text>
        ) : null}
      </View>
      <View style={[styles.controls, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}>
        <IconButton icon="remove" label={`${label} −`} onPress={dec} disabled={value <= min} size={18} />
        <Text variant="callout" style={styles.value}>
          {display}
        </Text>
        <IconButton icon="add" label={`${label} +`} onPress={inc} disabled={value >= max} size={18} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Wraps the +/- control under the label at large Dynamic Type sizes.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.xs },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  controls: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  value: { minWidth: 64, textAlign: 'center', fontVariant: ['tabular-nums'], fontWeight: '600' },
});
