/**
 * Heights for the "New video" sheet. At half height it shows four options on a regular iPhone.
 * It opens tall instead when they would not fit:
 * - large text;
 * - shorter phones (iPhone SE, mini);
 * - iPad, where a form sheet is a centred card whose half height is about 360 pt. There the fourth
 *   option ended up below the card, and a tap on it landed outside the card and closed the sheet
 *   (CI iPad tour, 2026-12-09).
 */
export function createSheetDetents(win: { fontScale: number; height: number }, isPad: boolean): number[] {
  const tall = isPad || win.fontScale > 1.3 || win.height < 850;
  return tall ? [0.9] : [0.55, 0.9];
}
