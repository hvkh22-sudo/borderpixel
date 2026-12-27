/**
 * Prepares eas.json for a TestFlight build in CI (not committed back): for an upload, the App Store Connect
 * app id and where `eas submit` finds the App Store Connect API key. Stops when the bundle id of the request
 * is not the app's own.
 * Usage: node scripts/testflightConfig.js <bundleId> [ascAppId]
 */
const fs = require('fs');
const path = require('path');

const { applyPublicEnv, purchasesGate, idProblem } = require('./buildEnv');

/** App Store Connect app ids are numeric ("Apple ID" on the app's page). */
function validAscAppId(id) {
  return typeof id === 'string' && /^\d{6,}$/.test(id);
}

/**
 * `eas submit --non-interactive` reads the API key only from the submit profile (or from a key stored
 * on EAS, which we do not have), not from the EXPO_ASC_* variables on their own. eas-json expands
 * "$NAME" from the environment in exactly these three fields, so the upload step must export them.
 * The values themselves are never written to a file.
 */
const ASC_KEY_FROM_ENV = {
  ascApiKeyPath: '$EXPO_ASC_API_KEY_PATH',
  ascApiKeyId: '$EXPO_ASC_KEY_ID',
  ascApiKeyIssuerId: '$EXPO_ASC_ISSUER_ID',
};

function applyTestflightConfig(easJson, ascAppId) {
  const eas = JSON.parse(JSON.stringify(easJson));
  if (ascAppId) {
    if (!validAscAppId(ascAppId)) throw new Error(`invalid App Store Connect app id: ${ascAppId}`);
    eas.submit = eas.submit ?? {};
    eas.submit.testflight = eas.submit.testflight ?? {};
    eas.submit.testflight.ios = { ...eas.submit.testflight.ios, ascAppId, ...ASC_KEY_FROM_ENV };
  }
  return eas;
}

module.exports = { applyTestflightConfig, validAscAppId };

if (require.main === module) {
  const [bundleId, ascAppId] = process.argv.slice(2);
  const root = path.resolve(__dirname, '..');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  const wrongId = idProblem('bundle_id', bundleId, read('app.json').expo.ios.bundleIdentifier);
  const gate = wrongId ? { level: 'error', message: wrongId } : purchasesGate('EXPO_PUBLIC_RC_IOS_KEY', process.env);
  if (gate) console.log(`::${gate.level}::${gate.message}`);
  if (gate?.level === 'error') process.exit(1);
  const eas = applyTestflightConfig(read('eas.json'), ascAppId || undefined);
  // Public keys from repository secrets (passed as env by the workflow), names only in the log.
  const withEnv = applyPublicEnv(eas, 'testflight', process.env);
  fs.writeFileSync(path.join(root, 'eas.json'), `${JSON.stringify(withEnv.eas, null, 2)}\n`);
  // With build_id there is no new build, so nothing is set in the one that is uploaded.
  if (!process.env.EAS_BUILD_ID) console.log(`public build values set: ${withEnv.set.length ? withEnv.set.join(', ') : 'none'}`);
  console.log(`bundle id: ${bundleId}${ascAppId ? `, ascAppId set` : ''}`);
}
