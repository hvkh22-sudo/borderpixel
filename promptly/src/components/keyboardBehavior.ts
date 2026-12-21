import { Platform } from 'react-native';

/** First Android API level where the app window is edge-to-edge (Android 15; always on from 16). */
export const ANDROID_EDGE_TO_EDGE_API = 35;

/**
 * KeyboardAvoidingView behavior for sheets and keyboard screens.
 * iOS never resizes the window for the keyboard, so it always needs 'padding'.
 * Android 15+ windows are edge-to-edge (RN 0.88 turns the flag on, and a Modal follows it), so
 * SOFT_INPUT_ADJUST_RESIZE no longer shrinks the window and 'padding' is needed there too.
 * Android 14 and below still resize the window themselves; padding on top would lift the content twice.
 */
export function keyboardAvoidBehavior(): 'padding' | undefined {
  if (Platform.OS === 'ios') return 'padding';
  if (Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= ANDROID_EDGE_TO_EDGE_API) {
    return 'padding';
  }
  return undefined;
}
