/**
 * Navigation trace (B62, temporary): short `[navtrace]` lines in the system log, so a CI failure can tell
 * apart why an iOS deep link's sheet reached the screen only on the next touch (ios-e2e job 152340273905):
 * the link reaching JS late, the router state changing late, or the native sheet presentation stalling
 * (transition started but never ended). The lines carry route NAMES and the link's first path segment
 * only: never ids, params, query strings, script text or anything personal. console.info reaches os_log
 * at Info level in release builds (RCTLog.mm RCTDefaultLogFunction), which is not kept on disk, so CI
 * reads it with a live `log stream` (.github/scripts/ios-navtrace.sh). Remove once B62 is closed.
 */
export const NAV_TRACE_TAG = '[navtrace]';

/** Top-level route segments a link may name; anything else is logged as "other". */
const KNOWN_SEGMENTS = new Set([
  'captions',
  'create',
  'export',
  'onboarding',
  'paywall',
  'prepare',
  'record',
  'scripts',
  'settings',
  'studio',
  'take',
  'takes',
  'templates',
]);

export function navTrace(event: string): void {
  console.info(`${NAV_TRACE_TAG} ${event}`);
}

/**
 * The first path segment of a link, from an allow-list: promptly://export/<id> and promptly:///export/<id>
 * give "export"; for http(s) links the host is skipped. Ids, queries and fragments are never returned.
 */
export function linkSegment(url: string | null | undefined): string {
  if (!url) return 'none';
  const m = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(url);
  if (!m) return 'other';
  const scheme = (m[1] ?? '').toLowerCase();
  let rest = (m[2] ?? '').split(/[?#]/)[0] ?? '';
  if (scheme === 'http' || scheme === 'https') rest = rest.replace(/^\/\/[^/]*/, '');
  const first = rest.split('/').find((s) => s.length > 0) ?? '';
  if (first === '') return 'root';
  const name = first.toLowerCase();
  return KNOWN_SEGMENTS.has(name) ? name : 'other';
}

/** The part of a navigation state this reads: route names only. */
type AnyState = { routes?: readonly { name: string; state?: AnyState }[] } | null | undefined;

/** The app stack's route names in order (e.g. "index,create,export/[id]"); never params. */
export function describeRoutes(state: AnyState): string {
  let s = state;
  // expo-router's root state is one "__root" route whose own state is the app's stack: step down
  // through single-route containers to the list that holds the screens.
  while (s?.routes?.length === 1 && s.routes[0]?.state?.routes?.length) s = s.routes[0].state;
  if (!s || !s.routes || s.routes.length === 0) return 'empty';
  return s.routes.map((r) => r.name).join(',');
}
