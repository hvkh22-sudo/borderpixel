import { HeaderHeightContext } from 'expo-router/react-navigation';
import { useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeProvider';
import { readable, spacing } from '../theme/tokens';
import { useReadableGutter } from '../theme/useReadableGutter';
import { keyboardAvoidBehavior } from './keyboardBehavior';

interface Props {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  keyboard?: boolean;
}

export function Screen({ children, scroll = true, edges = ['bottom'], footer, contentStyle, keyboard }: Props) {
  const { colors } = useTheme();
  const gutter = useReadableGutter();
  // The header grows with the text size, so offset by its measured height rather than a constant.
  const headerHeight = useContext(HeaderHeightContext) ?? 90;
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg + gutter }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, styles.content, readable, contentStyle]}>{children}</View>
  );
  const inner = (
    <>
      {body}
      {footer ? (
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <View style={styles.footerInner}>{footer}</View>
        </View>
      ) : null}
    </>
  );
  return (
    <SafeAreaView edges={edges} style={[styles.flex, { backgroundColor: colors.background }]}>
      {keyboard ? (
        // See keyboardAvoidBehavior: on edge-to-edge Android 11+ adjustResize no longer shrinks the window.
        <KeyboardAvoidingView style={styles.flex} behavior={keyboardAvoidBehavior()} keyboardVerticalOffset={headerHeight}>
          {inner}
        </KeyboardAvoidingView>
      ) : (
        inner
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  // The hairline spans the screen; the buttons inside keep to the content column.
  footer: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  footerInner: { gap: spacing.sm, ...readable },
});
