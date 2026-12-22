import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView, type Metrics } from 'react-native-safe-area-context';

import { t } from '../localization/i18n';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import { readable, spacing } from '../theme/tokens';
import { Button } from './Button';
import { Text } from './Text';

// Render at once with the launch-time insets instead of waiting a frame for a measurement.
const NO_INSETS: Metrics = { frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

interface Props {
  /** Re-renders the failed screen (Expo Router's `retry`). */
  onRetry: () => void;
}

/**
 * Shown instead of a white screen when a screen throws while rendering (root ErrorBoundary).
 * It replaces the root layout, so it brings its own safe area and theme providers and status bar.
 * The error text is not shown or sent anywhere: it can contain script text.
 */
export function AppErrorScreen({ onRetry }: Props) {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics ?? NO_INSETS}>
      <ThemeProvider>
        <Body onRetry={onRetry} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Body({ onRetry }: Props) {
  const { colors, dark } = useTheme();
  const goHome = () => {
    try {
      router.replace('/');
    } catch {
      // No navigator mounted (the root layout itself failed): retrying is all that is left.
    }
    onRetry();
  };
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
      {/* The root layout's status bar may have gone with the crashed tree: without this, Android kept
          its last style (white icons) on the light background in Light appearance. */}
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={styles.content} testID="app-error">
        <Text variant="headline" accessibilityRole="header" center>
          {t('errors.screenTitle')}
        </Text>
        <Text muted center>
          {t('errors.screenBody')}
        </Text>
        <Button testID="app-error-retry" label={t('common.retry')} icon="refresh" onPress={onRetry} />
        <Button testID="app-error-home" label={t('errors.goHome')} variant="secondary" onPress={goHome} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.lg, ...readable },
});
