/**
 * Error codes of `promptly-media` rejections (see nativeMedia.ts). Kept apart from the facade so
 * callers can classify errors even where the facade itself is mocked or the module is missing.
 *
 * The platforms spell the same code differently: Android rejects with the bare name ("Cancelled"),
 * while expo-modules-core on iOS turns a Swift `Exception(name: "Interrupted")` without an explicit
 * code into "ERR_INTERRUPTED" (customCode ?? "ERR_" + UPPER_SNAKE(name)). Both spellings are
 * accepted for each code.
 */
function codeOf(e: unknown): unknown {
  return (e as { code?: unknown } | null | undefined)?.code;
}

/** A job the system stopped (iOS AVError.operationInterrupted, e.g. the app left the foreground). */
export function isInterruptedError(e: unknown): boolean {
  const code = codeOf(e);
  return code === 'Interrupted' || code === 'ERR_INTERRUPTED';
}

/** A job cancelled through its Job.cancel(). */
export function isCancelledError(e: unknown): boolean {
  const code = codeOf(e);
  return code === 'Cancelled' || code === 'ERR_CANCELLED';
}
