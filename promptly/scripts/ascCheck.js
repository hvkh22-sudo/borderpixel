/**
 * Read-only check of the TestFlight secrets, for CI. Prints only names, formats and HTTP statuses,
 * never a value, an account name or an app name (the repository and its logs are public).
 *
 * Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, APPLE_TEAM_ID, EXPO_TOKEN (presence only here),
 *      BUNDLE_ID (optional: is it registered with Apple yet? Any id but the app's own fails).
 * Usage: node scripts/ascCheck.js   (exit 1 when something is missing or refused)
 */
const crypto = require('crypto');

const { idProblem } = require('./buildEnv');

const FORMATS = {
  EXPO_TOKEN: (v) => v.length >= 20,
  ASC_KEY_ID: (v) => /^[A-Z0-9]{10}$/.test(v),
  ASC_ISSUER_ID: (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
  ASC_KEY_P8: (v) => /-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(v),
  APPLE_TEAM_ID: (v) => /^[A-Z0-9]{10}$/.test(v),
};

/**
 * One line per secret: missing, spaces around it, wrong format, or ok. No values.
 * The workflow passes a secret on exactly as stored, so stray spaces fail here; only the .p8 text
 * may have line breaks around it.
 */
function checkSecrets(env) {
  return Object.entries(FORMATS).map(([name, ok]) => {
    const raw = env[name] ?? '';
    const v = raw.trim();
    if (!v) return { name, status: 'missing' };
    if (v !== raw && name !== 'ASC_KEY_P8') return { name, status: 'has spaces or line breaks around it' };
    return { name, status: ok(v) ? 'ok' : 'wrong format' };
  });
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** App Store Connect API token (ES256 JWT, 10 minutes). */
function ascToken({ keyId, issuerId, keyP8, now = Math.floor(Date.now() / 1000) }) {
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iss: issuerId, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' }));
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${payload}`), {
    key: keyP8,
    dsaEncoding: 'ieee-p1363',
  });
  return `${header}.${payload}.${b64url(signature)}`;
}

/** What an HTTP status from App Store Connect means for the next step, in plain words. */
function explainStatus(what, status) {
  if (status === 200) return `${what}: allowed`;
  if (status === 401) return `${what}: refused (401): key id, issuer id or .p8 do not match, or the key was revoked`;
  if (status === 403) return `${what}: refused (403): the key's role cannot do this (Admin is needed for certificates)`;
  return `${what}: HTTP ${status}`;
}

async function ascGet(token, path) {
  const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  let count = null;
  if (res.ok) {
    const body = await res.json();
    count = Array.isArray(body.data) ? body.data.length : null;
  }
  return { status: res.status, count };
}

async function main(env = process.env) {
  let failed = false;
  console.log('--- secrets (names and format only)');
  for (const r of checkSecrets(env)) {
    console.log(`${r.status === 'ok' ? 'PASS' : 'FAIL'} ${r.name}: ${r.status}`);
    if (r.status !== 'ok') failed = true;
  }
  // A check that passes with a mistyped id would promise that the next build takes it. It does not.
  const bundleId = (env.BUNDLE_ID ?? '').trim();
  const wrongId = bundleId ? idProblem('bundle_id', bundleId, require('../app.json').expo.ios.bundleIdentifier) : null;
  if (wrongId) {
    console.log(`FAIL ${wrongId}`);
    failed = true;
  }
  const keyOk = ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8'].every((n) => FORMATS[n]((env[n] ?? '').trim()));
  if (!keyOk) {
    console.log('--- App Store Connect API: not tried (key secrets missing or malformed)');
    return failed ? 1 : 0;
  }
  console.log('--- App Store Connect API (read-only requests)');
  let token;
  try {
    token = ascToken({ keyId: env.ASC_KEY_ID.trim(), issuerId: env.ASC_ISSUER_ID.trim(), keyP8: env.ASC_KEY_P8.trim() });
  } catch {
    console.log('FAIL key: the .p8 text could not be read as a private key');
    return 1;
  }
  const apps = await ascGet(token, '/v1/apps?limit=1');
  console.log(`${apps.status === 200 ? 'PASS' : 'FAIL'} ${explainStatus('list apps', apps.status)}`);
  if (apps.status !== 200) failed = true;
  const certs = await ascGet(token, '/v1/certificates?limit=1');
  console.log(`${certs.status === 200 ? 'PASS' : 'FAIL'} ${explainStatus('list certificates', certs.status)}`);
  if (certs.status !== 200) failed = true;
  if (bundleId && !wrongId) {
    const ids = await ascGet(token, `/v1/bundleIds?filter[identifier]=${encodeURIComponent(bundleId)}&limit=1`);
    if (ids.status === 200) console.log(`INFO bundle id ${bundleId}: ${ids.count ? 'already registered (its Declared Age Range capability must be on, docs/launch/age-signal.md)' : 'not registered yet: register it with the Declared Age Range capability before the first signing (docs/launch/age-signal.md)'}`);
    else console.log(`FAIL ${explainStatus('look up the bundle id', ids.status)}`);
  }
  return failed ? 1 : 0;
}

module.exports = { checkSecrets, ascToken, explainStatus, main };

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    () => {
      console.log('FAIL the check itself failed (network?)');
      process.exit(1);
    },
  );
}
