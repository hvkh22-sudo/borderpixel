import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { t } from "../localization/i18n";
import { useTheme } from "../theme/ThemeProvider";
import { spacing } from "../theme/tokens";

/** Below this, a local read finishes before a spinner could help; showing one would only flash. */
export const LOADING_DELAY_MS = 400;

/**
 * Placeholder while a screen reads its data. Empty at first, then a spinner announced as
 * "Loading…" if the read takes longer than LOADING_DELAY_MS (a slow or busy device).
 */
export function DelayedLoading({ testID = "loading" }: { testID?: string }) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <View
      testID={testID}
      style={styles.wrap}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("common.loading")}
      accessibilityLiveRegion="polite"
    >
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: spacing.xl, alignItems: "center" },
});
