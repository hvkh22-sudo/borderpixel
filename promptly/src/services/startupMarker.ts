/**
 * Startup marker (B104): one fixed line in the system log the first time the root layout renders, so CI
 * can time an iOS cold start on the simulator (.github/scripts/startup-ios.sh: from the launch command to
 * this line, median of 5, report only). It marks the JS bundle loaded and React's first commit of the
 * app shell (Home may still be loading), not a drawn frame of Home.
 * The line is a constant: no ids, routes, settings, script text or anything personal. console.info
 * reaches os_log at Info level in release builds (RCTLog), which a live `log stream` on the simulator
 * reads (the same path the removed B62 trace used). Logged once per JS runtime.
 */
export const STARTUP_MARKER = '[startup] first-render';

let logged = false;

export function logFirstRender(): void {
  if (logged) return;
  logged = true;
  console.info(STARTUP_MARKER);
}
