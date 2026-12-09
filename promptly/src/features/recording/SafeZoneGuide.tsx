import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { safeZoneBands } from './safeZones';

/**
 * Shades the areas short-video apps cover with their own buttons and captions (safeZones.ts).
 * A React Native view over the camera preview, like the teleprompter: never in the recorded file.
 * Ignores touches, so it never blocks a control.
 */
export function SafeZoneGuide() {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const bands = safeZoneBands(size.width, size.height);
  return (
    <View
      testID="record-safe-zone"
      style={styles.fill}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {bands.map((b) => (
        <View key={b.side} testID={`record-safe-zone-${b.side}`} style={[styles.band, { left: b.x, top: b.y, width: b.width, height: b.height }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Band x values are physical (the other apps' button column is on the right whatever the UI
  // language). RTL layouts swap `left` to the right edge, so this subtree is laid out LTR.
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none', direction: 'ltr' },
  band: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.10)', borderColor: 'rgba(255,255,255,0.45)', borderWidth: StyleSheet.hairlineWidth, borderStyle: 'dashed' },
});
