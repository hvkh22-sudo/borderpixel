/**
 * Which eas.json build profiles reach the stores, and what they must not set.
 *
 * Founder decision (2026-12-13): the binary that reaches the stores has burn-in OFF and no AI
 * service URL. The store workflows build `testflight` (promptly-testflight.yml) and `play`
 * (promptly-play.yml); `production` is the plain release profile. TestFlight testers therefore
 * test what ships. `development` and `preview` are internal builds that keep burn-in and the
 * Diagnostics overrides on for device testing.
 */
const RELEASE_PROFILES = ['testflight', 'play', 'production'];
const INTERNAL_PROFILES = ['development', 'preview'];

/** The `EXPO_PUBLIC_SUPPORT_EMAIL || '<fallback>'` default in src/services/config.ts, or ''. */
function supportEmailFallback(configSource) {
  const m = /EXPO_PUBLIC_SUPPORT_EMAIL\s*\|\|\s*['"]([^'"]*)['"]/.exec(configSource);
  return m ? m[1].trim() : '';
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Human-readable problems for every release profile (empty when the launch settings hold). */
function releaseProfileProblems(eas, supportFallback) {
  const out = [];
  for (const name of RELEASE_PROFILES) {
    const profile = eas.build?.[name];
    if (!profile) {
      out.push(`${name}: missing from eas.json`);
      continue;
    }
    const env = profile.env ?? {};
    if (env.EXPO_PUBLIC_FLAG_BURN_IN === 'on') out.push(`${name}: EXPO_PUBLIC_FLAG_BURN_IN is "on" (burn-in must be off in store builds)`);
    if ((env.EXPO_PUBLIC_AI_BASE_URL ?? '').trim()) out.push(`${name}: EXPO_PUBLIC_AI_BASE_URL is set (no AI service in store builds)`);
    if (env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES === 'on')
      out.push(`${name}: EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES is "on" (Diagnostics overrides are internal only)`);
    // config.ts reads `EXPO_PUBLIC_SUPPORT_EMAIL || fallback`, so an empty value falls back.
    const email = (env.EXPO_PUBLIC_SUPPORT_EMAIL ?? '').trim() || supportFallback;
    if (!EMAIL.test(email ?? '')) out.push(`${name}: no support e-mail resolves`);
  }
  return out;
}

module.exports = { RELEASE_PROFILES, INTERNAL_PROFILES, releaseProfileProblems, supportEmailFallback };
