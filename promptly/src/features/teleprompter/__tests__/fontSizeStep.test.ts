import { canStepFontSize, PROMPTER_FONT_MAX, PROMPTER_FONT_MIN, PROMPTER_FONT_STEP, stepFontSize } from '../fontSizeStep';

describe('stepFontSize', () => {
  it('moves one step up or down', () => {
    expect(stepFontSize(30, 1)).toBe(30 + PROMPTER_FONT_STEP);
    expect(stepFontSize(30, -1)).toBe(30 - PROMPTER_FONT_STEP);
  });

  it('stays within the same limits as the setup screen', () => {
    expect(stepFontSize(PROMPTER_FONT_MAX, 1)).toBe(PROMPTER_FONT_MAX);
    expect(stepFontSize(PROMPTER_FONT_MIN, -1)).toBe(PROMPTER_FONT_MIN);
    expect(stepFontSize(200, -1)).toBe(PROMPTER_FONT_MAX);
    expect(stepFontSize(3, 1)).toBe(PROMPTER_FONT_MIN);
  });

  it('snaps an odd stored size onto the step grid', () => {
    expect(stepFontSize(31, 1)).toBe(32);
    expect(stepFontSize(31, -1)).toBe(30);
  });

  it('falls back to the default for a corrupt value', () => {
    expect(stepFontSize(NaN, 1)).toBe(32);
  });

  it('says whether a step is possible (for disabling A- / A+)', () => {
    expect(canStepFontSize(PROMPTER_FONT_MAX, 1)).toBe(false);
    expect(canStepFontSize(PROMPTER_FONT_MAX, -1)).toBe(true);
    expect(canStepFontSize(PROMPTER_FONT_MIN, -1)).toBe(false);
    expect(canStepFontSize(30, 1)).toBe(true);
  });
});
