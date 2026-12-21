import { useCallback, useRef } from 'react';

import { notify } from '../components/notify';
import { t } from '../localization/i18n';
import { logDiagnostic } from '../services/diagnosticsLog';

/** Long enough for a pushed screen to cover the button; short enough not to feel stuck. */
export const SINGLE_FLIGHT_HOLD_MS = 800;

/**
 * One action at a time per screen: `const once = useSingleFlight()` then `onPress={once(save)}`.
 * While an action runs, and for a short hold after it (navigation is animating), further taps on
 * any button wrapped by the same hook are ignored. A double tap therefore creates one script, opens
 * one screen and writes one version. A failure is logged and reported instead of failing silently:
 * `once(save, 'save_script')` logs under that code (snake_case, no user content), else `action_failed`.
 */
export function useSingleFlight(holdMs = SINGLE_FLIGHT_HOLD_MS) {
  const busy = useRef(false);
  return useCallback(
    <A extends unknown[]>(action: (...args: A) => unknown, code = 'action_failed') =>
      (...args: A): void => {
        if (busy.current) return;
        busy.current = true;
        Promise.resolve()
          .then(() => action(...args))
          .catch((e: unknown) => {
            logDiagnostic('storage', code, e);
            notify(t('errors.generic'));
          })
          .finally(() => {
            setTimeout(() => {
              busy.current = false;
            }, holdMs);
          });
      },
    [holdMs],
  );
}
