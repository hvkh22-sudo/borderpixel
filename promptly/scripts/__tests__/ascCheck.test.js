const crypto = require('crypto');
const { checkSecrets, bundleIdLines, ascToken, explainStatus, main } = require('../ascCheck');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const p8 = privateKey.export({ type: 'pkcs8', format: 'pem' });

const good = {
  EXPO_TOKEN: 'x'.repeat(40),
  ASC_KEY_ID: 'ABC123DEF4',
  ASC_ISSUER_ID: '69a6de7e-1234-47e3-e053-5b8c7c11a4d1',
  ASC_KEY_P8: p8,
  APPLE_TEAM_ID: 'Z9Y8X7W6V5',
};

describe('ascCheck', () => {
  it('reports every secret as ok when present and well formed', () => {
    expect(checkSecrets(good).map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  });

  it('reports missing and malformed secrets by name, never by value', () => {
    const r = checkSecrets({ ...good, EXPO_TOKEN: '', ASC_KEY_ID: 'abc', ASC_KEY_P8: 'not a key' });
    expect(r).toEqual([
      { name: 'EXPO_TOKEN', status: 'missing' },
      { name: 'ASC_KEY_ID', status: 'wrong format' },
      { name: 'ASC_ISSUER_ID', status: 'ok' },
      { name: 'ASC_KEY_P8', status: 'wrong format' },
      { name: 'APPLE_TEAM_ID', status: 'ok' },
    ]);
    expect(JSON.stringify(r)).not.toContain('not a key');
  });

  // The workflow hands the secret on exactly as stored, so a pasted space would break the build or
  // the upload after this check had passed.
  it('fails a secret with spaces or line breaks around it, without printing it', () => {
    for (const name of ['EXPO_TOKEN', 'ASC_KEY_ID', 'ASC_ISSUER_ID', 'APPLE_TEAM_ID']) {
      for (const value of [` ${good[name]}`, `${good[name]}\n`, `${good[name]}\r\n`, `\t${good[name]} `]) {
        const r = checkSecrets({ ...good, [name]: value });
        expect(r.find((x) => x.name === name).status).toBe('has spaces or line breaks around it');
        expect(JSON.stringify(r)).not.toContain(good[name]);
      }
    }
  });

  it('accepts line breaks around the .p8 text, and reports a blank secret as missing', () => {
    expect(checkSecrets({ ...good, ASC_KEY_P8: `\n${p8}\n` })[3].status).toBe('ok');
    expect(checkSecrets({ ...good, APPLE_TEAM_ID: ' \n' })[4].status).toBe('missing');
  });

  it('signs an App Store Connect token that verifies with the key', () => {
    const now = 1_800_000_000;
    const token = ascToken({ keyId: good.ASC_KEY_ID, issuerId: good.ASC_ISSUER_ID, keyP8: p8, now });
    const [h, p, s] = token.split('.');
    const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
    expect(dec(h)).toEqual({ alg: 'ES256', kid: 'ABC123DEF4', typ: 'JWT' });
    expect(dec(p)).toEqual({ iss: good.ASC_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' });
    const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
    expect(ok).toBe(true);
    expect(Buffer.from(s, 'base64url')).toHaveLength(64);
  });

  // Without key secrets nothing is sent to Apple, so this runs offline.
  it("fails a check whose bundle id is not the app's own, and says which one is", async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const own = require('../../app.json').expo.ios.bundleIdentifier;
    const said = async (id) => {
      log.mockClear();
      await main({ BUNDLE_ID: id });
      return log.mock.calls.map((c) => c[0]).filter((l) => l.includes('bundle_id'));
    };
    expect(await said(`${own}x`)).toEqual([`FAIL bundle_id is "${own}x", but app.json says "${own}". It can never change after the first upload.`]);
    expect(await said(own)).toEqual([]);
    expect(await said('')).toEqual([]);
    log.mockRestore();
  });

  // eas-cli registers a missing id itself, without the capability, and the build then fails at signing.
  describe('the App ID', () => {
    const own = 'com.example.app';
    const answer = (identifier, types) => ({
      data: [{ id: 'B1', attributes: { identifier }, relationships: { bundleIdCapabilities: { data: types.map((_, i) => ({ id: `C${i}` })) } } }],
      included: [...types.map((capabilityType, i) => ({ type: 'bundleIdCapabilities', id: `C${i}`, attributes: { capabilityType } })),
        { type: 'bundleIdCapabilities', id: 'other', attributes: { capabilityType: 'DECLARED_AGE_RANGE' } }],
    });
    it('fails when it is not registered, also when only a longer id is', () => {
      for (const body of [{ data: [] }, answer(`${own}.dev`, ['DECLARED_AGE_RANGE'])]) {
        expect(bundleIdLines(own, body)).toEqual([expect.stringMatching(/^FAIL .*not registered yet.*Declared Age Range/)]);
      }
    });
    it('passes with the capability, and warns when its own list does not show it', () => {
      expect(bundleIdLines(own, answer(own, ['IN_APP_PURCHASE', 'DECLARED_AGE_RANGE'])).map((l) => l.slice(0, 4))).toEqual(['PASS', 'PASS']);
      expect(bundleIdLines(own, answer(own, ['IN_APP_PURCHASE'])).map((l) => l.slice(0, 4))).toEqual(['PASS', 'WARN']);
    });
  });

  it('explains the statuses that decide the next step', () => {
    expect(explainStatus('list apps', 200)).toBe('list apps: allowed');
    expect(explainStatus('x', 401)).toContain('do not match');
    expect(explainStatus('x', 403)).toContain('Admin');
    expect(explainStatus('x', 500)).toBe('x: HTTP 500');
  });
});
