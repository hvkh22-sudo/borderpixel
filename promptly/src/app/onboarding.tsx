import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { decorative } from '../components/a11y';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import { t, type TKey } from '../localization/i18n';
import { track } from '../services/analytics';
import { support } from '../services/deviceSupport';
import { useSettings } from '../state/settings';
import { useTheme } from '../theme/ThemeProvider';
import { radius, readable, spacing } from '../theme/tokens';
import { useReadableGutter } from '../theme/useReadableGutter';
import { recognizerSettled, useRecheckUntil } from '../hooks/useRecheckUntil';

/**
 * The promises on the welcome screen, limited to what this build and device do: Voice Follow and
 * captions only where supported; without burn-in, captions leave the app as an SRT file only.
 */
function welcomeCopy() {
  const captions = support.captions().ok;
  const burnIn = support.burnIn().ok;
  type Point = { icon: keyof typeof Ionicons.glyphMap; key: TKey };
  const points: Point[] = [{ icon: 'eye-off-outline', key: 'onboarding.point1' }];
  if (support.voiceFollow().ok) points.push({ icon: 'mic-outline', key: 'onboarding.point2' });
  if (captions) points.push({ icon: 'text-outline', key: burnIn ? 'onboarding.point3' : 'onboarding.point3Srt' });
  const subtitle: TKey = !captions ? 'onboarding.subtitleNoCaptions' : burnIn ? 'onboarding.subtitle' : 'onboarding.subtitleSrt';
  return { points, subtitle };
}

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const recognizerFeaturesSettled = () => recognizerSettled(support.captions()) && recognizerSettled(support.voiceFollow());

/** One screen, no account, no paywall: get the user to their first take. */
export default function Onboarding() {
  useRecheckUntil(recognizerFeaturesSettled);
  const { colors } = useTheme();
  const gutter = useReadableGutter();
  const { points, subtitle } = welcomeCopy();
  const finish = () => {
    useSettings.getState().set({ onboardingDone: true });
    track({ name: 'onboarding_completed' });
    // On a first run Home itself draws this screen, so the setting above is enough and dismissTo stays
    // where it is. Opened by a camfident://onboarding link (warm, or cold start via initialRouteName
    // 'index') it returns to the Home underneath instead of stacking a second one.
    router.dismissTo('/');
  };
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
      {/* Scrolls so the points never slide under the footer at large Dynamic Type sizes. */}
      <ScrollView style={styles.flex} contentContainerStyle={[styles.body, { paddingHorizontal: spacing.xl + gutter }]}>
        <View {...decorative} style={[styles.logo, { backgroundColor: colors.primary }]}>
          <Ionicons name="reader-outline" size={34} color="#fff" />
        </View>
        <Text variant="display" accessibilityRole="header">
          {t('onboarding.title')}
        </Text>
        <Text muted>{t(subtitle)}</Text>
        <View style={styles.points}>
          {points.map((p) => (
            <View key={p.key} testID={`onboarding-${p.key.slice('onboarding.'.length)}`} style={styles.point}>
              <View {...decorative} style={[styles.pointIcon, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name={p.icon} size={20} color={colors.primary} />
              </View>
              <Text variant="callout" style={styles.flex}>
                {t(p.key)}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Button testID="onboarding-start" label={t('onboarding.start')} onPress={finish} size="lg" />
        <Text variant="caption" muted center>
          {t('onboarding.privacy')}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexGrow: 1, padding: spacing.xl, gap: spacing.lg, justifyContent: 'center' },
  logo: { width: 64, height: 64, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  points: { gap: spacing.md, marginTop: spacing.md },
  point: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pointIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.md, ...readable },
});
