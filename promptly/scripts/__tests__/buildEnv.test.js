const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { applyPublicEnv, purchasesGate } = require('../buildEnv');

const eas = { build: { testflight: { env: { EXPO_PUBLIC_FLAG_BURN_IN: 'on' } }, play: {} } };

describe('public build values from CI secrets', () => {
  it('copies well-formed RevenueCat keys into the profile and keeps its other values', () => {
    const { eas: out, set } = applyPublicEnv(eas, 'testflight', { EXPO_PUBLIC_RC_IOS_KEY: 'appl_AbCdEf123456', OTHER: 'x' });
    expect(out.build.testflight.env).toEqual({ EXPO_PUBLIC_FLAG_BURN_IN: 'on', EXPO_PUBLIC_RC_IOS_KEY: 'appl_AbCdEf123456' });
    expect(set).toEqual(['EXPO_PUBLIC_RC_IOS_KEY']);
    expect(eas.build.testflight.env).not.toHaveProperty('EXPO_PUBLIC_RC_IOS_KEY');
  });

  it('creates the env block when the profile has none, and trims stray whitespace', () => {
    const { eas: out } = applyPublicEnv(eas, 'play', { EXPO_PUBLIC_RC_ANDROID_KEY: ' goog_AbCdEf123456\n' });
    expect(out.build.play.env).toEqual({ EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_AbCdEf123456' });
  });

  it('sets nothing when the secrets are absent or empty', () => {
    expect(applyPublicEnv(eas, 'play', { EXPO_PUBLIC_RC_ANDROID_KEY: '' }).set).toEqual([]);
  });

  it('rejects a key that is present but malformed, such as a secret key or the wrong platform', () => {
    expect(() => applyPublicEnv(eas, 'play', { EXPO_PUBLIC_RC_ANDROID_KEY: 'sk_live_123456789012' })).toThrow(/does not look like/);
    expect(() => applyPublicEnv(eas, 'testflight', { EXPO_PUBLIC_RC_IOS_KEY: 'goog_AbCdEf123456' })).toThrow(/does not look like/);
  });

  it('fails on an unknown profile', () => {
    expect(() => applyPublicEnv(eas, 'nope', {})).toThrow(/no build profile/);
  });
});

describe('a store upload without a purchases key', () => {
  const gate = (env) => purchasesGate('EXPO_PUBLIC_RC_IOS_KEY', env);

  it('stops an upload and names the secret and the field', () => {
    for (const env of [{ ACTION: 'submit' }, { ACTION: 'submit', EXPO_PUBLIC_RC_IOS_KEY: ' \n', ALLOW_NO_PURCHASES: 'false' }]) {
      const r = gate(env);
      expect(r.level).toBe('error');
      expect(r.message).toContain('RC_IOS_KEY');
      expect(r.message).toContain('allow_no_purchases');
    }
    expect(purchasesGate('EXPO_PUBLIC_RC_ANDROID_KEY', { ACTION: 'submit' }).message).toContain('RC_ANDROID_KEY');
  });

  it('only warns when the upload was allowed, or nothing is uploaded', () => {
    expect(gate({ ACTION: 'submit', ALLOW_NO_PURCHASES: 'true' }).level).toBe('warning');
    expect(gate({ ACTION: 'build' }).level).toBe('warning');
    expect(gate({ ACTION: 'credentials' }).level).toBe('warning');
    expect(gate({}).level).toBe('warning');
  });

  it('says nothing when the key is there', () => {
    expect(gate({ ACTION: 'submit', EXPO_PUBLIC_RC_IOS_KEY: 'appl_AbCdEf123456' })).toBeNull();
  });

  // The two config scripts as CI runs them, on a copy so the repository files are never touched.
  describe.each([
    ['testflightConfig.js', 'com.example.app', 'RC_IOS_KEY'],
    ['playConfig.js', 'com.example.app', 'RC_ANDROID_KEY'],
  ])('%s', (script, id, secret) => {
    const run = (env) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-config-'));
      fs.mkdirSync(path.join(dir, 'scripts'));
      for (const f of [script, 'buildEnv.js']) fs.copyFileSync(path.join(__dirname, '..', f), path.join(dir, 'scripts', f));
      for (const f of ['app.json', 'eas.json']) fs.copyFileSync(path.join(__dirname, '../..', f), path.join(dir, f));
      const r = spawnSync(process.execPath, [path.join(dir, 'scripts', script), id], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
      const app = fs.readFileSync(path.join(dir, 'app.json'), 'utf8');
      fs.rmSync(dir, { recursive: true, force: true });
      return { code: r.status, out: r.stdout + r.stderr, patched: app.includes(`"${id}"`) };
    };

    it('fails an upload before anything is patched', () => {
      const r = run({ ACTION: 'submit' });
      expect(r.code).toBe(1);
      expect(r.out).toMatch(new RegExp(`^::error::.*${secret}.*allow_no_purchases`, 'm'));
      expect(r.patched).toBe(false);
    });

    it('goes on with a warning when allowed, and for a build', () => {
      for (const env of [{ ACTION: 'submit', ALLOW_NO_PURCHASES: 'true' }, { ACTION: 'build' }]) {
        const r = run(env);
        expect(r.code).toBe(0);
        expect(r.out).toMatch(new RegExp(`^::warning::.*${secret}`, 'm'));
        expect(r.patched).toBe(true);
      }
    });
  });
});
