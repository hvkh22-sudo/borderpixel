import { useEffect, useRef, useState } from 'react';

import type { Support } from '../features/platform/support';

/** How often a "no" is checked again while the screen is open (matches deviceSupport's re-probe). */
export const RECHECK_MS = 3000;
/** How long after mount the checks go on; a device that still says no after this keeps the answer. */
export const RECHECK_LIMIT_MS = 60_000;

/**
 * True when a support answer can no longer change while the app runs. Flag, OS and native-module
 * checks come before the recognizer in deviceSupport, so `no_recognizer` is the only "no" that can
 * turn into a yes (the recognizer comes back); polling any other "no" would be wasted.
 */
export function recognizerSettled(s: Support): boolean {
  return s.ok || s.reason !== 'no_recognizer';
}

/**
 * Re-renders the caller once `isSettled()` turns true. For device answers that can change while a
 * screen is open: the speech recognizer reports "unavailable" for a while in some states (iOS right
 * after a language change, or offline for a server-backed locale), and a screen that read support
 * once kept hiding Voice Follow, captions or the Subscription screen's Upgrade until it was reopened.
 * Checks every RECHECK_MS for up to RECHECK_LIMIT_MS after mount, only while the answer is not
 * settled; settling re-renders once and stops. The latest `isSettled` is used, so an inline arrow
 * does not restart the timer.
 */
export function useRecheckUntil(isSettled: () => boolean): void {
  const [, setTick] = useState(0);
  const latest = useRef(isSettled);
  useEffect(() => {
    latest.current = isSettled;
  });
  useEffect(() => {
    if (latest.current()) return;
    let elapsed = 0;
    const id = setInterval(() => {
      elapsed += RECHECK_MS;
      if (latest.current()) {
        clearInterval(id);
        setTick((n) => n + 1);
      } else if (elapsed >= RECHECK_LIMIT_MS) {
        clearInterval(id);
      }
    }, RECHECK_MS);
    return () => clearInterval(id);
  }, []);
}
