/**
 * Public build-time values that come from GitHub repository secrets in CI and must reach the EAS
 * build: EAS cloud builds do not see the runner's environment, only eas.json (patched in the runner,
 * never committed) and EAS's own variables. Only the values listed here are copied, and only when
 * they look right, so a mistyped secret fails the CI step instead of producing a build that silently
 * has no purchases.
 *
 * RevenueCat public SDK keys are not secret (they ship inside the app); they are kept in secrets only
 * so they are set in one place.
 */
const PUBLIC_VARS = {
  EXPO_PUBLIC_RC_IOS_KEY: /^appl_[A-Za-z0-9]{10,}$/,
  EXPO_PUBLIC_RC_ANDROID_KEY: /^goog_[A-Za-z0-9]{10,}$/,
};

/** Returns { eas, set: [names] }; throws on a value that is present but malformed. */
function applyPublicEnv(easJson, profile, env) {
  const eas = JSON.parse(JSON.stringify(easJson));
  const build = eas.build?.[profile];
  if (!build) throw new Error(`no build profile "${profile}" in eas.json`);
  const set = [];
  for (const [name, shape] of Object.entries(PUBLIC_VARS)) {
    const v = (env[name] ?? '').trim();
    if (!v) continue;
    if (!shape.test(v)) throw new Error(`${name} does not look like a RevenueCat public key`);
    build.env = { ...build.env, [name]: v };
    set.push(name);
  }
  return { eas, set };
}

/** The repository secret each value comes from. */
const SECRET_NAMES = {
  EXPO_PUBLIC_RC_IOS_KEY: 'RC_IOS_KEY',
  EXPO_PUBLIC_RC_ANDROID_KEY: 'RC_ANDROID_KEY',
};

/**
 * A build without its RevenueCat key has a paywall that cannot sell. That is fine for a test build,
 * but an upload to a store must say so on purpose (allow_no_purchases).
 * Env: the key itself, ACTION (the workflow's action), ALLOW_NO_PURCHASES ("true" to upload anyway).
 * Returns null when the key is there, else { level: 'error' | 'warning', message }.
 */
function purchasesGate(name, env) {
  if ((env[name] ?? '').trim()) return null;
  const secret = SECRET_NAMES[name];
  if (env.ACTION === 'submit' && env.ALLOW_NO_PURCHASES !== 'true') {
    return {
      level: 'error',
      message: `The repository secret ${secret} is empty, so purchases would be switched off in the uploaded app. Add the secret, or set allow_no_purchases to true (request file or workflow input) to upload without purchases.`,
    };
  }
  return { level: 'warning', message: `The repository secret ${secret} is empty: purchases are switched off in this build.` };
}

module.exports = { applyPublicEnv, purchasesGate, PUBLIC_VARS };
