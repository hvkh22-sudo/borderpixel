import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';

/**
 * Status bar style for a screen presented as `modal` (the paywall, AI Studio). On iOS that is a page
 * sheet: the screen under it shrinks back and the band above the sheet shows the black window, so the
 * root layout's theme style (dark icons in Light appearance) vanished there. Light icons on iPhone. On iPad
 * (a centred card over the dimmed screen, not checked on a device) and on Android (a full-screen themed
 * page) it follows the theme. React Native's StatusBar keeps
 * a stack in mount order (the latest wins) and pops this entry on unmount. Only while focused, like
 * Record's override: a screen pushed on top gets its own style back.
 * (Form sheets with fractional detents, like New video and Export, do not shrink the screen under them.)
 */
export function ModalStatusBar() {
  const focused = useIsFocused();
  const { dark } = useTheme();
  if (!focused) return null;
  // iPad shows a regular-width page sheet as a centred card over the dimmed screen, with no black band.
  const blackBand = Platform.OS === 'ios' && !Platform.isPad;
  return <StatusBar style={blackBand ? 'light' : dark ? 'light' : 'dark'} />;
}
