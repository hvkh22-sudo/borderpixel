/*
 * Record controls row (portrait): the side groups must fit their slots beside the record button at
 * any font scale on narrow phones, so no tap meant for "+" (faster) lands on the record button.
 */
import { touchTarget } from '../../../theme/tokens';
import {
  RECORD_BUTTON_SIZE,
  SIDE_HIT_SLOP,
  WPM_CAPTION_MAX_SCALE,
  recordControlsLayout,
  sideGroupWidth,
} from '../controlsLayout';

const WIDTHS = [320, 360, 375, 390, 430];
const SCALES = [1, 1.3, 1.8, 2, 3.12];
const cases = WIDTHS.flatMap((width) => SCALES.map((fontScale) => [width, fontScale] as const));

describe('recordControlsLayout (portrait)', () => {
  it.each(cases)('at %d pt and font scale %d the row fits the window', (width, fontScale) => {
    const l = recordControlsLayout({ width, fontScale, landscape: false });
    expect(l.paddingHorizontal).toBeGreaterThanOrEqual(0);
    const used = 2 * l.paddingHorizontal + 2 * l.gap + 2 * l.slotWidth + RECORD_BUTTON_SIZE;
    expect(used).toBeLessThanOrEqual(width);
  });

  it.each(cases)('at %d pt and font scale %d every side group fits its slot', (width, fontScale) => {
    const l = recordControlsLayout({ width, fontScale, landscape: false });
    for (const group of ['speed', 'playback', 'restart'] as const) {
      expect(sideGroupWidth(group, l)).toBeLessThanOrEqual(l.slotWidth);
    }
  });

  it.each(cases)('at %d pt and font scale %d the side buttons\u2019 hit slop stops short of the record button', (width, fontScale) => {
    const l = recordControlsLayout({ width, fontScale, landscape: false });
    // Groups are centred in their slot; the slot is `gap` away from the record button.
    for (const group of ['speed', 'playback'] as const) {
      const clearance = l.gap + (l.slotWidth - sideGroupWidth(group, l)) / 2;
      expect(clearance).toBeGreaterThanOrEqual(SIDE_HIT_SLOP);
    }
  });

  it('caps the speed caption\u2019s text scale and keeps the 48 pt buttons', () => {
    expect(WPM_CAPTION_MAX_SCALE).toBeLessThanOrEqual(1.5);
    const big = recordControlsLayout({ width: 360, fontScale: 3.12, landscape: false });
    const capped = recordControlsLayout({ width: 360, fontScale: WPM_CAPTION_MAX_SCALE, landscape: false });
    expect(big.captionWidth).toBe(capped.captionWidth);
    expect(sideGroupWidth('playback', big)).toBeGreaterThanOrEqual(2 * touchTarget);
  });

  it('stacks the speed value above the -/+ pair when the three do not fit in a row', () => {
    // 360 pt (the bug report): the inline group used to overflow its 120 pt slot.
    expect(recordControlsLayout({ width: 360, fontScale: 1.8, landscape: false }).stackWpm).toBe(true);
    expect(recordControlsLayout({ width: 320, fontScale: 1, landscape: false }).stackWpm).toBe(true);
    // A wide phone keeps the familiar - 150 + row.
    expect(recordControlsLayout({ width: 430, fontScale: 1, landscape: false }).stackWpm).toBe(false);
  });

  it('a stacked speed group stays no taller than the record button', () => {
    const l = recordControlsLayout({ width: 320, fontScale: 3.12, landscape: false });
    expect(l.stackWpm).toBe(true);
    expect(l.stackedHeight).toBeLessThanOrEqual(RECORD_BUTTON_SIZE);
  });
});

describe('recordControlsLayout (landscape)', () => {
  it.each(SCALES)('at font scale %d the groups fit the trailing column', (fontScale) => {
    const l = recordControlsLayout({ width: 844, fontScale, landscape: true });
    for (const group of ['speed', 'playback', 'restart'] as const) {
      expect(sideGroupWidth(group, l)).toBeLessThanOrEqual(l.slotWidth);
    }
    expect(l.paddingHorizontal).toBe(0);
  });
});
