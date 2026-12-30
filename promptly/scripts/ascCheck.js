/**
 * Read-only check of the TestFlight secrets, for CI. Prints only names, formats and HTTP statuses,
 * never a value, an account name or an app name (the repository and its logs are public).
 *
 * Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, APPLE_TEAM_ID, EXPO_TOKEN (presence only here),
 *      BUNDLE_ID (optional, the app's own id from app.json when empty; any other id fails). It must be
 *      registered with Apple: eas-cli would register a missing one itself, without Declared Age Range.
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
  return { status: res.status, body: res.ok ? await res.json() : null };
}

/**
 * What Apple's answer to `bundleIds?include=bundleIdCapabilities` means. The filter also returns ids that
 * only contain the one asked for, so the exact one is picked. Apple does not document a capability type
 * for Declared Age Range, so a list without one is a warning to look by eye, not a failure.
 */
function bundleIdLines(bundleId, body) {
  const own = (body?.data ?? []).find((d) => d.attributes?.identifier === bundleId);
  const where = 'docs/launch/age-signal.md';
  if (!own) return [`FAIL bundle id ${bundleId}: not registered yet. Register it by hand with the Declared Age Range capability, before the first signing (${where})`];
  const linked = new Set((own.relationships?.bundleIdCapabilities?.data ?? []).map((c) => c.id));
  const types = (body.included ?? []).filter((c) => c.type === 'bundleIdCapabilities' && linked.has(c.id)).map((c) => String(c.attributes?.capabilityType));
  return [
    `PASS bundle id ${bundleId}: registered`,
    types.some((c) => /AGE/.test(c) && /RANGE/.test(c))
      ? 'PASS Declared Age Range: on'
      : `WARN Declared Age Range: Apple's list does not show it. Open the id on developer.apple.com and check that it is ticked (${where})`,
  ];
}

async function main(env = process.env) {
  let failed = false;
  console.log('--- secrets (names and format only)');
  for (const r of checkSecrets(env)) {
    console.log(`${r.status === 'ok' ? 'PASS' : 'FAIL'} ${r.name}: ${r.status}`);
    if (r.status !== 'ok') failed = true;
  }
  // A check that passes with a mistyped id would promise that the next build takes it. It does not.
  const ownId = require('../app.json').expo.ios.bundleIdentifier;
  const bundleId = (env.BUNDLE_ID ?? '').trim() || ownId;
  const wrongId = idProblem('bundle_id', bundleId, ownId);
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
  if (!wrongId) {
    const ids = await ascGet(token, `/v1/bundleIds?filter[identifier]=${encodeURIComponent(bundleId)}&include=bundleIdCapabilities&limit=200`);
    const lines = ids.status === 200 ? bundleIdLines(bundleId, ids.body) : [`FAIL ${explainStatus('look up the bundle id', ids.status)}`];
    for (const line of lines) console.log(line);
    if (lines.some((l) => l.startsWith('FAIL'))) failed = true;
  }
  return failed ? 1 : 0;
}

module.exports = { checkSecrets, bundleIdLines, ascToken, explainStatus, main };

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    () => {
      console.log('FAIL the check itself failed (network?)');
      process.exit(1);
    },
  );
}
