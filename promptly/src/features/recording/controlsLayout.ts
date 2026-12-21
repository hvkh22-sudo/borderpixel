/**
 * Record screen controls: how the side groups (speed - value +, play/pause, restart) fit beside the
 * record button.
 *
 * Portrait: one row [side slot][record button][side slot]. The slots are equal flex boxes, so the
 * record button stays centred and never shrinks; this module picks the row padding and gap so that
 * each group fits its slot on phones down to 320 pt at any text size, with enough clear space that
 * the side buttons' hit slop stops at the record button's edge (a tap meant for "+" used to stop
 * the take: the fixed 120 + 82 + 120 pt row did not fit a 360 pt phone). When the speed value does
 * not fit between its - and + buttons, it stacks above them.
 *
 * Landscape: a trailing column; the groups sit above and below the record button, so only the
 * column width bounds them.
 *
 * Jest has no layout engine: widths here are estimates (worst case: the widest speed value) used
 * both by the screen and by tests that check the fit.
 */
import { spacing, touchTarget, typography } from '../../theme/tokens';
import { MAX_WPM } from '../teleprompter/scrollModel';

export const RECORD_BUTTON_SIZE = 82;
export const LANDSCAPE_CONTROLS_WIDTH = 150;
/** IconButton's hitSlop: a side button also takes taps this far outside its box. */
export const SIDE_HIT_SLOP = 8;
/** Space between buttons inside a side group. */
export const SIDE_BUTTON_GAP = spacing.xs;
/** Space between the stacked speed value and its - + pair. */
export const STACK_GAP = spacing.xxs;
/**
 * The speed value is a three-digit number that is also spoken through its accessibility label, so
 * it stops growing early rather than pushing the controls apart.
 */
export const WPM_CAPTION_MAX_SCALE = 1.3;
/** Row padding the controls had before; kept wherever the slots still fit. */
const PREFERRED_PADDING = spacing.xl;
const MIN_PADDING = spacing.sm;
/** Tabular digit advance as a share of the font size (system fonts are about 0.55 to 0.6 em). */
const DIGIT_EM = 0.62;
const WPM_DIGITS = String(MAX_WPM).length;
/** Two buttons side by side: the widest fixed group (- + when stacked, play + restart). */
const PAIR_WIDTH = 2 * touchTarget + SIDE_BUTTON_GAP;

export interface RecordControlsLayout {
  /** Portrait row padding at each end (0 in landscape: the column has a fixed width). */
  paddingHorizontal: number;
  /** Space between each side slot and the record button. */
  gap: number;
  /** Width each side slot gets. */
  slotWidth: number;
  /** Show the speed value above the - + pair instead of between them. */
  stackWpm: boolean;
  /** Fixed box for the speed value (tabular, widest value), so it does not jump as it changes. */
  captionWidth: number;
  /** Height of the stacked speed group (value over buttons). */
  stackedHeight: number;
}

export type SideGroup = 'speed' | 'playback' | 'restart';

export function recordControlsLayout({ width, fontScale, landscape }: { width: number; fontScale: number; landscape: boolean }): RecordControlsLayout {
  const scale = Math.min(Math.max(fontScale || 1, 1), WPM_CAPTION_MAX_SCALE);
  const captionWidth = Math.ceil(WPM_DIGITS * DIGIT_EM * typography.caption.fontSize * scale);
  const stackedHeight = Math.ceil(typography.caption.lineHeight * scale) + STACK_GAP + touchTarget;
  const inlineSpeed = 2 * touchTarget + 2 * SIDE_BUTTON_GAP + captionWidth;

  if (landscape) {
    return { paddingHorizontal: 0, gap: 0, slotWidth: LANDSCAPE_CONTROLS_WIDTH, stackWpm: inlineSpeed > LANDSCAPE_CONTROLS_WIDTH, captionWidth, stackedHeight };
  }

  // The gap keeps every hit slop off the record button even when a group fills its slot.
  const gap = SIDE_HIT_SLOP;
  // The smallest slot that holds a pair; spend what is left on padding, up to the preferred amount.
  const minSlot = Math.max(PAIR_WIDTH, captionWidth);
  const spare = (width - RECORD_BUTTON_SIZE - 2 * gap - 2 * minSlot) / 2;
  const paddingHorizontal = Math.max(0, Math.min(PREFERRED_PADDING, Math.max(MIN_PADDING, Math.floor(spare))));
  const slotWidth = (width - 2 * paddingHorizontal - 2 * gap - RECORD_BUTTON_SIZE) / 2;
  return { paddingHorizontal, gap, slotWidth, stackWpm: inlineSpeed > slotWidth, captionWidth, stackedHeight };
}

/** Width a side group takes in this layout. */
export function sideGroupWidth(group: SideGroup, layout: RecordControlsLayout): number {
  switch (group) {
    case 'speed':
      return layout.stackWpm ? Math.max(PAIR_WIDTH, layout.captionWidth) : 2 * touchTarget + 2 * SIDE_BUTTON_GAP + layout.captionWidth;
    case 'playback':
      return PAIR_WIDTH;
    case 'restart':
      return touchTarget;
  }
}
