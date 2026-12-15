import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppErrorScreen } from '../components/AppErrorScreen';
import { NavTrace } from '../components/NavTrace';
import { createSheetDetents } from '../components/sheetDetents';
import { useBootstrap } from '../hooks/useBootstrap';
import { t } from '../localization/i18n';
import { installGlobalErrorHandler, logDiagnostic } from '../services/diagnosticsLog';
import { navTrace } from '../services/navTrace';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';

// A deep link opened with the app closed (promptly://paywall, …/record/<id>) still gets Home under it,
// so Back / Close always has somewhere to go (several screens have no header and no back gesture).
export const unstable_settings = { initialRouteName: 'index' };

// There is no crash reporter: uncaught JS errors go to the local diagnostics log (B35), which the user
// can copy from Help. Installed when the app's JS loads, before any screen can throw.
installGlobalErrorHandler();
// B62 trace, positive control: proves on CI that the trace lines reach the captured log at all.
navTrace('boot');

function Navigator() {
  const { colors, dark } = useTheme();
  const { ready } = useBootstrap();
  const createDetents = createSheetDetents(useWindowDimensions(), Platform.OS === 'ios' && Platform.isPad);
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator color={colors.primary} accessibilityLabel={t('common.loading')} />
      </View>
    );
  }
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <NavTrace />
      <Stack
        // B62 trace: native transitions (iOS: viewWillAppear / viewDidAppear), route names only.
        screenListeners={({ route }) => ({
          transitionStart: (e) => navTrace(`transition-start ${route.name} closing=${e.data.closing}`),
          transitionEnd: (e) => navTrace(`transition-end ${route.name} closing=${e.data.closing}`),
        })}
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="index" options={{ title: '', headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="create" options={{ presentation: 'formSheet', headerShown: false, sheetAllowedDetents: createDetents }} />
        <Stack.Screen name="templates" options={{ title: t('templates.title') }} />
        <Stack.Screen name="scripts/index" options={{ title: t('library.title') }} />
        <Stack.Screen name="scripts/[id]" options={{ title: '' }} />
        <Stack.Screen name="studio" options={{ presentation: 'modal', title: t('studio.title') }} />
        <Stack.Screen name="prepare/[id]" options={{ title: t('prepare.title') }} />
        <Stack.Screen name="record/[id]" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="take/[id]" options={{ title: t('preview.title') }} />
        <Stack.Screen name="captions/[id]" options={{ title: t('captions.title') }} />
        <Stack.Screen name="export/[id]" options={{ presentation: 'formSheet', headerShown: false, sheetAllowedDetents: [0.7, 0.95] }} />
        <Stack.Screen name="takes" options={{ title: t('takes.title') }} />
        <Stack.Screen name="paywall" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="settings/index" options={{ title: t('settings.title') }} />
        <Stack.Screen name="settings/subscription" options={{ title: t('subscription.title') }} />
        <Stack.Screen name="settings/privacy" options={{ title: t('privacy.title') }} />
        <Stack.Screen name="settings/help" options={{ title: t('help.title') }} />
        <Stack.Screen name="settings/licenses" options={{ title: t('licenses.title') }} />
        <Stack.Screen name="settings/diagnostics" options={{ title: t('diagnostics.title') }} />
      </Stack>
    </>
  );
}

/** A screen that throws while rendering shows a recoverable error screen, not a white one. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  if (__DEV__) console.warn('screen error caught by the root ErrorBoundary');
  // Logged once per error, sanitized (paths and quoted text removed); never shown on screen.
  useEffect(() => logDiagnostic('render', 'render_error', error), [error]);
  return <AppErrorScreen onRetry={() => void retry()} />;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <Navigator />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
