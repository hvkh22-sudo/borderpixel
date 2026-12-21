/**
 * Above this text size the editor makes room for the script while the keyboard is up (audit
 * check 7): at AX5 on the iOS Simulator the header, title, chips, stats, fit meter and the Record
 * footer left about one line of the body (CI job 151937015233). The chips, the fit meter and the
 * footer step aside until the keyboard goes down; the stats line stays, it carries the save state.
 * Same threshold as the tall "New video" sheet (components/sheetDetents.ts).
 */
export const COMPACT_EDITOR_FONT_SCALE = 1.3;

/**
 * Below this much height (dp) above the keyboard the editor uses the compact layout at any text
 * size. At the default text size the fixed items take about 345 dp: status bar and header 80,
 * content padding 32, title about 38, folder chip 44, stats 17, fit meter about 22, four gaps 32
 * and the Record footer 80. On a 360x640 Android phone with a 275 dp keyboard (365 dp left) that
 * left the body less than one 27 dp line. At 420 dp the normal layout still leaves about three
 * lines; the compact one frees about 160 dp more (chips, fit meter and footer). A phone in
 * landscape (about 390 dp tall) is always below it, even when the keyboard height is unknown.
 * Tall phones keep the normal layout (844 high with a 336 keyboard leaves 508).
 */
export const COMPACT_EDITOR_MIN_SPACE = 420;

export interface EditorLayoutInput {
  keyboardUp: boolean;
  fontScale: number;
  /** `useWindowDimensions().height`. */
  windowHeight: number;
  /** The keyboard's height while it is up (0 when unknown). */
  keyboardHeight: number;
}

/** Whether the editor hides its chips, fit meter and Record footer to give the body room. */
export function shouldUseCompactEditor({ keyboardUp, fontScale, windowHeight, keyboardHeight }: EditorLayoutInput): boolean {
  if (!keyboardUp) return false;
  if (fontScale > COMPACT_EDITOR_FONT_SCALE) return true;
  return windowHeight - keyboardHeight < COMPACT_EDITOR_MIN_SPACE;
}
