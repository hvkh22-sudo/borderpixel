/**
 * Keeps React Native's layout direction in step with the UI language.
 *
 * expo-localization (config plugin `supportsRTL: true`) allows RTL natively
 * before React loads, so a Hebrew or Arabic device normally starts mirrored already.
 * This covers the remaining mismatches — e.g. a Persian device (no Persian UI
 * yet, so English text) that would otherwise get a mirrored English layout,
 * or a device that switched language since the last launch.
 * I18nManager changes only apply after the app restarts; we do not force a
 * reload at start-up, so a mismatch is corrected on the next launch.
 */
import { I18nManager } from 'react-native';

import { majorityDirection, scriptTextAlign } from '../features/teleprompter/textDirection';
import { isRtl } from './i18n';

export interface DirectionManager {
  isRTL: boolean;
  allowRTL(allow: boolean): void;
  forceRTL(force: boolean): void;
}

/** Returns true when a change was scheduled (takes effect after restart). */
export function syncLayoutDirection(manager: DirectionManager = I18nManager): boolean {
  const wantRtl = isRtl();
  if (manager.isRTL === wantRtl) return false;
  manager.allowRTL(wantRtl);
  manager.forceRTL(wantRtl);
  return true;
}

/** Layout direction currently in effect (true = mirrored). */
export function layoutIsRtl(): boolean {
  return I18nManager.isRTL;
}

/** Transform for direction-bearing icons (chevrons, forward arrows, undo/redo) in a mirrored layout. */
export function flipInRtl(): { transform: { scaleX: number }[] } | undefined {
  return I18nManager.isRTL ? { transform: [{ scaleX: -1 }] } : undefined;
}

/**
 * Style for user content (scripts, captions) in text inputs: direction follows
 * the content's dominant script (as in the prompter); empty text follows the UI
 * so the placeholder reads right.
 *
 * TextInput does not swap 'left'/'right' in an RTL layout the way <Text> does (seen in Hebrew
 * on both the Android emulator and the iOS Simulator: RTL script text sat on the left edge),
 * so for inputs the alignment is the physical edge. For <Text>, use contentTextStyle.
 */
export function contentDirectionStyle(
  text: string,
  layoutRtl: boolean = I18nManager.isRTL,
): { writingDirection: 'rtl' | 'ltr'; textAlign: 'left' | 'right' } {
  const direction = majorityDirection(text, layoutRtl ? 'rtl' : 'ltr');
  return { writingDirection: direction, textAlign: direction === 'rtl' ? 'right' : 'left' };
}

/**
 * Style for user content (script titles) shown in <Text>: direction follows the content's
 * dominant script, and the text sits on that direction's start edge.
 *
 * Unlike TextInput, <Text> swaps 'left'/'right' in an RTL layout, so the physical-edge value from
 * contentDirectionStyle would put a Hebrew title on the left of a Hebrew UI. Same rule as the
 * prompter's scriptTextAlign: flip once more for an RTL layout.
 */
export function contentTextStyle(
  text: string,
  layoutRtl: boolean = I18nManager.isRTL,
): { writingDirection: 'rtl' | 'ltr'; textAlign: 'left' | 'right' } {
  const direction = majorityDirection(text, layoutRtl ? 'rtl' : 'ltr');
  return { writingDirection: direction, textAlign: scriptTextAlign('left', direction, layoutRtl) as 'left' | 'right' };
}

/**
 * Wraps user content interpolated into UI copy in FSI ... PDI (first-strong isolate), so it keeps
 * its own direction without reordering the surrounding sentence ("Takes of “...”").
 */
export function bidiIsolate(text: string): string {
  return `\u2068${text}\u2069`;
}
