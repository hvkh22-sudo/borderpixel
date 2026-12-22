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
 *
 * One exception: Android recreates MainActivity when the phone language changes (no `locale` in
 * configChanges) and the root remounts in the same JS runtime. JS I18nManager.isRTL is a constant
 * read at bundle load, while the new native surface reads the direction afresh, so after an
 * English -> Hebrew switch the strings are Hebrew, native lays out right to left and JS still
 * thinks left to right. createLayoutDirectionSync detects that remount and asks for a JS reload,
 * which re-reads the constant.
 */
import { I18nManager } from 'react-native';

import { majorityDirection, scriptTextAlign } from '../features/teleprompter/textDirection';
import { isRtl, isRtlLanguage } from './i18n';

export interface DirectionManager {
  isRTL: boolean;
  allowRTL(allow: boolean): void;
  forceRTL(force: boolean): void;
}

/** Whether the device's first language lays out right to left (what native RTL follows when allowed). */
export function localeIsRtl(
  locale: { languageCode?: string | null; textDirection?: 'ltr' | 'rtl' | null } | undefined,
): boolean {
  if (locale?.textDirection) return locale.textDirection === 'rtl';
  return locale?.languageCode ? isRtlLanguage(locale.languageCode) : false;
}

/**
 * Writes the native direction flags for the UI language. RTL is forced only when the device's own
 * language would not mirror: a forced RTL is persisted and outlives the language, so it would keep
 * the layout mirrored after the phone goes back to English. When `deviceRtl` is unknown, RTL is
 * forced as before.
 */
function applyDirection(manager: DirectionManager, wantRtl: boolean, deviceRtl: boolean | undefined): void {
  manager.allowRTL(wantRtl);
  manager.forceRTL(wantRtl && deviceRtl !== true);
}

/** Returns true when a change was scheduled (takes effect after restart). */
export function syncLayoutDirection(manager: DirectionManager = I18nManager, deviceRtl?: boolean): boolean {
  const wantRtl = isRtl();
  if (manager.isRTL === wantRtl) return false;
  applyDirection(manager, wantRtl, deviceRtl);
  return true;
}

/** 'next-launch': flags written, applied on the next start. 'reload': reload JS now to apply them. */
export type LayoutDirectionChange = 'unchanged' | 'next-launch' | 'reload';

/**
 * Sync for each root mount within one JS runtime. The first mount behaves as syncLayoutDirection
 * (cold start: fixed on the next launch, never a reload). A later mount whose wanted direction or
 * device direction differs from the previous one is the Android activity recreated after a
 * language change: the native surface has just read the new direction, which the cached JS
 * constant does not reflect, so the flags are written and a reload is requested. The reload starts
 * a new runtime (first mount again), and a remount without a direction change (StrictMode's double
 * effect, English -> German) never reloads, so it cannot loop.
 */
export function createLayoutDirectionSync(
  manager: DirectionManager = I18nManager,
): (deviceRtl: boolean) => LayoutDirectionChange {
  let previous: { wantRtl: boolean; deviceRtl: boolean } | null = null;
  return (deviceRtl) => {
    const wantRtl = isRtl();
    const changed = previous !== null && (previous.wantRtl !== wantRtl || previous.deviceRtl !== deviceRtl);
    previous = { wantRtl, deviceRtl };
    if (changed) {
      applyDirection(manager, wantRtl, deviceRtl);
      return 'reload';
    }
    return syncLayoutDirection(manager, deviceRtl) ? 'next-launch' : 'unchanged';
  };
}

/** The app's sync: one per JS runtime, so a reload starts it afresh. */
export const syncLayoutDirectionOnMount = createLayoutDirectionSync();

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

/**
 * Wraps technical text (sizes like '1080×1920', 'A → B', '2000 ms') in LRI ... PDI (left-to-right
 * isolate). Unlike bidiIsolate it forces LTR: a string that starts with a digit has no strong
 * character first, so FSI could resolve it to the RTL paragraph direction and reorder it.
 */
export function ltrIsolate(text: string): string {
  return `\u2066${text}\u2069`;
}
