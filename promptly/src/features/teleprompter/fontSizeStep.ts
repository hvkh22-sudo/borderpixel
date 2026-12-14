/**
 * A- / A+ on the record screen: one step of the prompter text size, on the same
 * grid and within the same limits as the setup screen's Text size stepper.
 */
export const PROMPTER_FONT_MIN = 18;
export const PROMPTER_FONT_MAX = 64;
export const PROMPTER_FONT_STEP = 2;
const FALLBACK_SIZE = 30;

export function stepFontSize(size: number, direction: 1 | -1): number {
  const base = Number.isFinite(size) ? size : FALLBACK_SIZE;
  const steps = (base - PROMPTER_FONT_MIN) / PROMPTER_FONT_STEP;
  // An odd stored size lands on the nearest grid value in the direction pressed.
  const next =
    direction > 0
      ? PROMPTER_FONT_MIN + (Math.floor(steps) + 1) * PROMPTER_FONT_STEP
      : PROMPTER_FONT_MIN + (Math.ceil(steps) - 1) * PROMPTER_FONT_STEP;
  return Math.min(PROMPTER_FONT_MAX, Math.max(PROMPTER_FONT_MIN, next));
}

/** False at the limit, so the button can show as disabled. */
export function canStepFontSize(size: number, direction: 1 | -1): boolean {
  return stepFontSize(size, direction) !== size;
}
