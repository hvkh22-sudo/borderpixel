/**
 * B47: the CI test builds use the production flag set (no EXPO_PUBLIC_* feature flags, as in the
 * store profiles of eas.json), on Android and iOS alike, so e2e exercises what ships.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..', '..');
const wf = yaml.load(fs.readFileSync(path.join(ROOT, '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8'));
const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));

/** EXPO_PUBLIC_* names set anywhere in a job (job env, step env, or `X=... npx` in a run line). */
function publicFlags(job) {
  const names = new Set(Object.keys(job.env ?? {}).filter((k) => k.startsWith('EXPO_PUBLIC_')));
  for (const step of job.steps ?? []) {
    for (const k of Object.keys(step.env ?? {})) if (k.startsWith('EXPO_PUBLIC_')) names.add(k);
    for (const m of (step.run ?? '').matchAll(/\b(EXPO_PUBLIC_\w+)=/g)) names.add(m[1]);
  }
  return [...names].sort();
}

describe('CI builds the production flag set (B47)', () => {
  it('the store profiles set no burn-in or Diagnostics-override flag', () => {
    for (const p of ['production', 'testflight', 'play']) {
      expect(eas.build[p].env?.EXPO_PUBLIC_FLAG_BURN_IN).toBeUndefined();
      expect(eas.build[p].env?.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES).toBeUndefined();
    }
  });

  it('the Android test APK and the iOS simulator app are built without EXPO_PUBLIC_* flags', () => {
    expect(publicFlags(wf.jobs.android)).toEqual([]);
    expect(publicFlags(wf.jobs['ios-build'])).toEqual([]);
  });

  it('the helper sees flags in job env, step env and run lines (not vacuous)', () => {
    expect(publicFlags({ env: { EXPO_PUBLIC_FLAG_BURN_IN: 'on' } })).toEqual(['EXPO_PUBLIC_FLAG_BURN_IN']);
    expect(publicFlags({ steps: [{ env: { EXPO_PUBLIC_X: '1' } }, { run: 'EXPO_PUBLIC_Y=on npx expo prebuild' }] })).toEqual(['EXPO_PUBLIC_X', 'EXPO_PUBLIC_Y']);
  });
});
