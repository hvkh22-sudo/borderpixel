import { Platform } from 'react-native';

/**
 * First Android API level (Android 11) where the app window is not resized for the keyboard.
 * Edge-to-edge is always on in this app: Expo SDK 58 prebuild forces edgeToEdgeEnabled=true in
 * gradle.properties, and React Native then calls window.enableEdgeToEdge() on every Android version.
 * With decorFitsSystemWindows=false, Android 11+ ignores SOFT_INPUT_ADJUST_RESIZE. Below API 30 the
 * legacy SYSTEM_UI_FLAG path still resizes the window; that is left as is and is a device check.
 */
export const ANDROID_NO_ADJUST_RESIZE_API = 30;

/**
 * KeyboardAvoidingView behavior for sheets and keyboard screens.
 * iOS never resizes the window for the keyboard, so it always needs 'padding'.
 * On Android 11+ (API 30+) the edge-to-edge window (a Modal follows it) is not shrunk by
 * adjustResize either (see ANDROID_NO_ADJUST_RESIZE_API), so 'padding' is needed there too.
 * Android 10 and below still resize the window themselves; padding on top would lift the content twice.
 */
export function keyboardAvoidBehavior(): 'padding' | undefined {
  if (Platform.OS === 'ios') return 'padding';
  if (Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= ANDROID_NO_ADJUST_RESIZE_API) {
    return 'padding';
  }
  return undefined;
}
