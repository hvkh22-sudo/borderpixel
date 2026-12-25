/**
 * Prepares app.json / eas.json for a Google Play build in CI (not committed back): sets the Android
 * package chosen by the founder and, for an upload, the service-account key path.
 * Usage: node scripts/playConfig.js <package> [serviceAccountKeyPath]
 */
const fs = require('fs');
const path = require('path');

const { applyPublicEnv, purchasesGate } = require('./buildEnv');

/** Java-style package, 2+ segments, each starting with a letter; no placeholder. Play's own rule. */
function validPackage(id) {
  return typeof id === 'string' && /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(id) && !/placeholder/i.test(id);
}

function applyPlayConfig(appJson, easJson, pkg, keyPath) {
  if (!validPackage(pkg)) throw new Error(`invalid Android package: ${pkg}`);
  const app = JSON.parse(JSON.stringify(appJson));
  app.expo.android = { ...app.expo.android, package: pkg };
  const eas = JSON.parse(JSON.stringify(easJson));
  if (keyPath) {
    eas.submit = eas.submit ?? {};
    eas.submit.play = eas.submit.play ?? {};
    eas.submit.play.android = { ...eas.submit.play.android, serviceAccountKeyPath: keyPath };
  }
  return { app, eas };
}

module.exports = { applyPlayConfig, validPackage };

if (require.main === module) {
  const [pkg, keyPath] = process.argv.slice(2);
  const gate = purchasesGate('EXPO_PUBLIC_RC_ANDROID_KEY', process.env);
  if (gate) console.log(`::${gate.level}::${gate.message}`);
  if (gate?.level === 'error') process.exit(1);
  const root = path.resolve(__dirname, '..');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  const { app, eas } = applyPlayConfig(read('app.json'), read('eas.json'), pkg, keyPath || undefined);
  fs.writeFileSync(path.join(root, 'app.json'), `${JSON.stringify(app, null, 2)}\n`);
  // Public keys from repository secrets (passed as env by the workflow), names only in the log.
  const withEnv = applyPublicEnv(eas, 'play', process.env);
  fs.writeFileSync(path.join(root, 'eas.json'), `${JSON.stringify(withEnv.eas, null, 2)}\n`);
  // With build_id there is no new build, so nothing is set in the one that is uploaded.
  if (!process.env.EAS_BUILD_ID) console.log(`public build values set: ${withEnv.set.length ? withEnv.set.join(', ') : 'none'}`);
  console.log(`package: ${pkg}${keyPath ? ', service account key set' : ''}`);
}
