/**
 * Prepares eas.json for a Google Play build in CI (not committed back): for an upload, the service-account
 * key path. Stops when the package of the request is not the app's own.
 * Usage: node scripts/playConfig.js <package> [serviceAccountKeyPath]
 */
const fs = require('fs');
const path = require('path');

const { applyPublicEnv, purchasesGate, idProblem } = require('./buildEnv');

function applyPlayConfig(easJson, keyPath) {
  const eas = JSON.parse(JSON.stringify(easJson));
  if (keyPath) {
    eas.submit = eas.submit ?? {};
    eas.submit.play = eas.submit.play ?? {};
    eas.submit.play.android = { ...eas.submit.play.android, serviceAccountKeyPath: keyPath };
  }
  return eas;
}

module.exports = { applyPlayConfig };

if (require.main === module) {
  const [pkg, keyPath] = process.argv.slice(2);
  const root = path.resolve(__dirname, '..');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  const wrongId = idProblem('package', pkg, read('app.json').expo.android.package);
  const gate = wrongId ? { level: 'error', message: wrongId } : purchasesGate('EXPO_PUBLIC_RC_ANDROID_KEY', process.env);
  if (gate) console.log(`::${gate.level}::${gate.message}`);
  if (gate?.level === 'error') process.exit(1);
  const eas = applyPlayConfig(read('eas.json'), keyPath || undefined);
  // Public keys from repository secrets (passed as env by the workflow), names only in the log.
  const withEnv = applyPublicEnv(eas, 'play', process.env);
  fs.writeFileSync(path.join(root, 'eas.json'), `${JSON.stringify(withEnv.eas, null, 2)}\n`);
  // With build_id there is no new build, so nothing is set in the one that is uploaded.
  if (!process.env.EAS_BUILD_ID) console.log(`public build values set: ${withEnv.set.length ? withEnv.set.join(', ') : 'none'}`);
  console.log(`package: ${pkg}${keyPath ? ', service account key set' : ''}`);
}
