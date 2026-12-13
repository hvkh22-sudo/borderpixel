/**
 * Guard over eas.json: the profiles that build the binaries reaching the stores ship what the
 * founder decided for launch (burn-in OFF, no AI service URL, no Diagnostics overrides) and resolve
 * a support e-mail. Internal profiles keep burn-in and the overrides for device testing.
 */
const fs = require('fs');
const path = require('path');

const { INTERNAL_PROFILES, RELEASE_PROFILES, releaseProfileProblems, supportEmailFallback } = require('../releaseProfiles');

const ROOT = path.resolve(__dirname, '..', '..');
const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
const configSource = fs.readFileSync(path.join(ROOT, 'src', 'services', 'config.ts'), 'utf8');
const fallback = supportEmailFallback(configSource);

describe('release profiles in eas.json', () => {
  it('names testflight, play and production as the release profiles, and all of them exist', () => {
    expect([...RELEASE_PROFILES].sort()).toEqual(['play', 'production', 'testflight']);
    for (const p of [...RELEASE_PROFILES, ...INTERNAL_PROFILES]) expect(eas.build).toHaveProperty(p);
  });

  it('the real eas.json has no release profile with burn-in, an AI URL, overrides or no support e-mail', () => {
    expect(releaseProfileProblems(eas, fallback)).toEqual([]);
  });

  it('internal profiles keep burn-in and the Diagnostics overrides on for testers', () => {
    for (const p of INTERNAL_PROFILES) {
      expect(eas.build[p].env?.EXPO_PUBLIC_FLAG_BURN_IN).toBe('on');
      expect(eas.build[p].env?.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES).toBe('on');
    }
  });

  it('the store workflows build only release profiles', () => {
    for (const wf of ['promptly-testflight.yml', 'promptly-play.yml']) {
      const file = path.join(ROOT, '..', '.github', 'workflows', wf);
      const used = [...fs.readFileSync(file, 'utf8').matchAll(/eas (?:build|submit)[^\n]*--profile (\S+)/g)].map((m) => m[1]);
      expect(used.length).toBeGreaterThan(0);
      for (const p of used) expect(RELEASE_PROFILES).toContain(p);
    }
  });

  it('reads the support e-mail fallback from config.ts', () => {
    expect(fallback).toMatch(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  });
});

describe('releaseProfileProblems', () => {
  const ok = { build: { testflight: {}, play: { env: { EXPO_PUBLIC_RC_ANDROID_KEY: 'x' } }, production: {} } };

  it('passes profiles without the launch-off settings', () => {
    expect(releaseProfileProblems(ok, 'a@b.co')).toEqual([]);
  });

  it('flags burn-in on, an AI URL and the Diagnostics overrides in any release profile', () => {
    const bad = { build: { ...ok.build, testflight: { env: { EXPO_PUBLIC_FLAG_BURN_IN: 'on', EXPO_PUBLIC_AI_BASE_URL: 'https://ai.example.com' } }, play: { env: { EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES: 'on' } } } };
    expect(releaseProfileProblems(bad, 'a@b.co')).toEqual([
      'testflight: EXPO_PUBLIC_FLAG_BURN_IN is "on" (burn-in must be off in store builds)',
      'testflight: EXPO_PUBLIC_AI_BASE_URL is set (no AI service in store builds)',
      'play: EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES is "on" (Diagnostics overrides are internal only)',
    ]);
  });

  it('flags a missing release profile', () => {
    expect(releaseProfileProblems({ build: { testflight: {}, play: {} } }, 'a@b.co')).toEqual(['production: missing from eas.json']);
  });

  it('flags an empty support e-mail, from the profile or the fallback', () => {
    expect(releaseProfileProblems(ok, '')).toEqual([
      'testflight: no support e-mail resolves',
      'play: no support e-mail resolves',
      'production: no support e-mail resolves',
    ]);
    expect(releaseProfileProblems({ build: { ...ok.build, play: { env: { EXPO_PUBLIC_SUPPORT_EMAIL: 'help@example.com' } } } }, '')).toEqual([
      'testflight: no support e-mail resolves',
      'production: no support e-mail resolves',
    ]);
    // An empty override falls back (config.ts uses ||), so a valid fallback still resolves.
    expect(releaseProfileProblems({ build: { ...ok.build, play: { env: { EXPO_PUBLIC_SUPPORT_EMAIL: '' } } } }, 'a@b.co')).toEqual([]);
  });
});

describe('storeClaims CLI profiles', () => {
  const { cliProfiles } = require('../storeClaims');

  it('checks every release profile when none is named, otherwise only the named one', () => {
    expect(cliProfiles([])).toEqual(RELEASE_PROFILES);
    expect(cliProfiles(['--site'])).toEqual(RELEASE_PROFILES);
    expect(cliProfiles(['preview', '--site'])).toEqual(['preview']);
  });
});
