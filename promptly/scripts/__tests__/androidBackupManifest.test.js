/**
 * B121: the backup comparison the android CI job runs on the generated manifest
 * (scripts/androidBackupManifest.js), on fixtures shaped like Expo's prebuild output and on the
 * real app.json and disclosure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');
const { spawnSync } = require('child_process');

const { backupSettings, backupProblems, expectedFromAppJson, ruleFile } = require('../androidBackupManifest');

const ROOT = path.resolve(__dirname, '..', '..');
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const disclosure = fs.readFileSync(path.join(ROOT, 'docs', 'launch', 'data-safety-android.md'), 'utf8');

// The <application> attributes `expo config --type introspect` reported for this app.json (2026-12-14).
const manifest = (extra = '') => `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.CAMERA"/>
  <application android:name=".MainApplication" android:label="@string/app_name" android:icon="@mipmap/ic_launcher"
    android:roundIcon="@mipmap/ic_launcher_round" android:allowBackup="true" android:theme="@style/AppTheme"
    android:supportsRtl="true" android:enableOnBackInvokedCallback="false" android:gwpAsanMode="never"${extra}>
    <activity android:name=".MainActivity" android:exported="true"/>
  </application>
</manifest>`;

describe('Android backup settings vs app.json and the disclosure (B121)', () => {
  it('app.json leaves backup at Expo/Android default (on), as the disclosure says', () => {
    expect(expectedFromAppJson(appJson)).toEqual({ allowBackup: true });
    expect(disclosure).toMatch(/### Android backup \(decided 2026-12-13: kept on, disclosed\)/);
    expect(disclosure).toMatch(/`allowBackup` stays at Android's default \(true\)/);
  });

  it('reads the three attributes from the <application> tag only', () => {
    expect(backupSettings(manifest())).toEqual({ allowBackup: 'true', fullBackupContent: null, dataExtractionRules: null });
    const withRules = manifest(' android:fullBackupContent="@xml/secure_store_backup_rules" android:dataExtractionRules="@xml/secure_store_data_extraction_rules"');
    expect(backupSettings(withRules)).toEqual({
      allowBackup: 'true',
      fullBackupContent: '@xml/secure_store_backup_rules',
      dataExtractionRules: '@xml/secure_store_data_extraction_rules',
    });
    expect(() => backupSettings('<manifest/>')).toThrow(/no <application>/);
  });

  it('passes the manifest Expo generates for this app.json', () => {
    expect(backupProblems(backupSettings(manifest()), appJson)).toEqual([]);
    // A missing allowBackup is true on Android.
    expect(backupProblems(backupSettings(manifest().replace(' android:allowBackup="true"', '')), appJson)).toEqual([]);
  });

  it('flags backup turned off, by allowBackup or by fullBackupContent="false"', () => {
    const off = backupProblems(backupSettings(manifest().replace('allowBackup="true"', 'allowBackup="false"')), appJson);
    expect(off).toEqual([
      'allowBackup is false in the manifest but true in app.json',
      'allowBackup is off, but data-safety-android.md discloses backup as kept on',
    ]);
    expect(backupProblems(backupSettings(manifest(' android:fullBackupContent="false"')), appJson)).toEqual([
      'fullBackupContent="false" turns Auto Backup off, but the disclosure says it is on',
    ]);
  });

  it('flags custom rule files (e.g. expo-secure-store adding its plugin) so the disclosure is revisited', () => {
    const p = backupProblems(backupSettings(manifest(' android:dataExtractionRules="@xml/secure_store_data_extraction_rules"')), appJson);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/^dataExtractionRules is set \(@xml\/secure_store_data_extraction_rules\): custom backup rules/);
  });

  it('flags a manifest that disagrees with an app.json that turns backup off', () => {
    const offJson = { expo: { android: { allowBackup: false } } };
    expect(backupProblems(backupSettings(manifest()), offJson)).toEqual(['allowBackup is true in the manifest but false in app.json']);
  });

  it('maps @xml/ rule references to res/xml files', () => {
    expect(ruleFile('@xml/rules', '/r')).toBe(path.join('/r', 'xml', 'rules.xml'));
    expect(ruleFile('false', '/r')).toBeNull();
    expect(ruleFile('@xml/rules', undefined)).toBeNull();
  });
});

describe('B121 gates the android job since its first CI record (N10)', () => {
  const wf = yaml.load(fs.readFileSync(path.join(ROOT, '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8'));
  const steps = wf.jobs.android.steps.filter((s) => /^Android backup settings .*\(B121\)$/.test(s.name ?? ''));

  it('runs both backup steps without continue-on-error', () => {
    expect(steps.map((s) => s.name)).toEqual(['Android backup settings after prebuild (B121)', 'Android backup settings in the merged manifest (B121)']);
    for (const s of steps) {
      expect(s).not.toHaveProperty('continue-on-error');
      expect(s.run).toContain('node scripts/androidBackupManifest.js');
    }
    // A missing merged manifest is an error now, not a warning.
    expect(steps[1].run).toContain('::error::merged release manifest not found');
  });

  it("checks Expo's maxSdkVersion-override output by name, not whichever merged manifest sorts first (B121 and C9)", () => {
    const all = wf.jobs.android.steps;
    const c9 = all.find((s) => s.name === 'Android permissions in the merged manifest (C9, report only)');
    const run = (script, files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merged-manifest-'));
      try {
        const bin = path.join(dir, 'bin');
        fs.mkdirSync(bin);
        fs.writeFileSync(path.join(bin, 'node'), '#!/bin/sh\necho "node $*"\n', { mode: 0o755 });
        for (const f of files) {
          fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
          fs.writeFileSync(path.join(dir, f), '<manifest/>');
        }
        // GitHub's default `run` shell on Linux: bash -e.
        const r = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
        return { status: r.status, out: r.stdout };
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    const base = 'android/app/build/intermediates/merged_manifest/release';
    // A task output that sorts before Expo's (the old `sort | head -n 1` would have picked it).
    const files = [`${base}/aaaReleaseManifest/AndroidManifest.xml`, `${base}/expoReleaseOverrideMaxSdkConflicts/AndroidManifest.xml`, `${base}/processReleaseMainManifest/AndroidManifest.xml`];
    for (const [step, js] of [[steps[1], 'androidBackupManifest.js'], [c9, 'androidPermissions.js']]) {
      const r = run(step.run, files);
      expect(r.status).toBe(0);
      expect(r.out).toContain(`node scripts/${js} ${base}/expoReleaseOverrideMaxSdkConflicts/AndroidManifest.xml`);
      // Every candidate is printed.
      for (const f of files) expect(r.out).toContain(`  ${f}`);
      // Without Expo's output: the first found, as before.
      expect(run(step.run, files.filter((f) => !f.includes('expo'))).out).toContain(`node scripts/${js} ${base}/aaaReleaseManifest/AndroidManifest.xml`);
    }
    expect(run(steps[1].run, []).status).toBe(1);
  });

  it('C9 and the APK size check still run when the gating B121 merged-manifest step fails (not when the build failed)', () => {
    const all = wf.jobs.android.steps;
    const build = all.find((s) => s.name === 'Assemble standalone test APK');
    expect(build.id).toBe('assemble');
    const b121 = all.findIndex((s) => s.name === 'Android backup settings in the merged manifest (B121)');
    for (const name of ['Android permissions in the merged manifest (C9, report only)', 'APK size (B103)']) {
      const i = all.findIndex((s) => s.name === name);
      expect(i).toBeGreaterThan(b121);
      expect(all[i].if).toBe("${{ !cancelled() && steps.assemble.outcome == 'success' }}");
    }
  });

  it('records the first CI result in the disclosure', () => {
    expect(disclosure).not.toMatch(/CI result: pending/);
    expect(disclosure).toMatch(/CI result: run 49773486685, android job 153337946995: `allowBackup=true`, no\s+`fullBackupContent`, no `dataExtractionRules`/);
  });
});
