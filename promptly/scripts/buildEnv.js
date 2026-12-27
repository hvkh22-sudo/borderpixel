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
 * Env: the key itself, ACTION (the workflow's action), ALLOW_NO_PURCHASES ("true" to upload anyway),
 * EAS_BUILD_ID (set only when build_id was given: an earlier build is uploaded as it is).
 * Returns null when there is nothing to say, else { level: 'error' | 'warning', message }.
 */
function purchasesGate(name, env) {
  const secret = SECRET_NAMES[name];
  const earlier = Boolean(env.EAS_BUILD_ID);
  if ((env[name] ?? '').trim()) {
    if (!earlier) return null;
    return {
      level: 'warning',
      message: `This uploads an earlier build (build_id): purchases are switched off in it if ${secret} was empty when it was built.`,
    };
  }
  if (env.ACTION === 'submit' && env.ALLOW_NO_PURCHASES !== 'true') {
    if (earlier) {
      return {
        level: 'error',
        message: `The repository secret ${secret} is empty. An earlier build does not change when the secret is added: add the secret and run submit WITHOUT build_id, so a new build includes it. To upload the earlier build anyway, set allow_no_purchases to true (request file or workflow input).`,
      };
    }
    return {
      level: 'error',
      message: `The repository secret ${secret} is empty, so purchases would be switched off in the uploaded app. Add the secret, or set allow_no_purchases to true (request file or workflow input) to upload without purchases.`,
    };
  }
  const effect = earlier ? 'the earlier build keeps what it was built with' : 'purchases are switched off in this build';
  return { level: 'warning', message: `The repository secret ${secret} is empty: ${effect}.` };
}

/**
 * What is wrong with the app id of a release request, or null. It must be the app's own (app.json), letter for
 * letter: a store never lets an app change it after the first upload, so a typo has to stop before one.
 */
function idProblem(field, given, own) {
  return given === own ? null : `${field} is "${given ?? ''}", but app.json says "${own}". It can never change after the first upload.`;
}

module.exports = { applyPublicEnv, purchasesGate, idProblem, PUBLIC_VARS };
