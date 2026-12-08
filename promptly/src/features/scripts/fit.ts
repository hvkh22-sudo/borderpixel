/**
 * "Fits 15/30/60/90 s" meter for the editor: how the estimated spoken length compares with the
 * common short-video lengths. Pure; the estimate comes from estimateSpeakingSeconds at the
 * creator's pace.
 */

export const FIT_TARGETS = [15, 30, 60, 90] as const;
export type FitTarget = (typeof FIT_TARGETS)[number];

/** fits: comfortably under; tight: the last 10 % (one stumble from going over); over. */
export type FitState = 'fits' | 'tight' | 'over';

export interface FitReport {
  targets: { target: FitTarget; state: FitState }[];
  /** Smallest target the script fits (tight counts), or null when it is over every target. */
  best: FitTarget | null;
  /** Seconds left under `best`, or seconds over the largest target when `best` is null. */
  marginSec: number;
}

export function fitState(seconds: number, target: number): FitState {
  if (seconds > target) return 'over';
  return seconds > target * 0.9 ? 'tight' : 'fits';
}

export function fitReport(seconds: number): FitReport {
  const targets = FIT_TARGETS.map((target) => ({ target, state: fitState(seconds, target) }));
  const best = targets.find((t) => t.state !== 'over')?.target ?? null;
  const largest = FIT_TARGETS[FIT_TARGETS.length - 1]!;
  return { targets, best, marginSec: best != null ? best - seconds : seconds - largest };
}
