/**
 * C9: the permission listing the android CI job runs on the merged release manifest
 * (scripts/androidPermissions.js), on fixture manifests shaped like Gradle's merged output, and the
 * CI step that runs it (report only until its first CI record).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');

const { AD_ID, manifestPackage, usesPermissions, expectedPermissions, permissionProblems, missingExpected, main } = require('../androidPermissions');

const ROOT = path.resolve(__dirname, '..', '..');
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const PKG = 'com.borderpixel.teleprompter';

const manifest = (extra = '') => `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${PKG}"
    android:versionCode="1"
    android:versionName="1.0.0" >

    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36" />

    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission
        android:name="android.permission.READ_EXTERNAL_STORAGE"
        android:maxSdkVersion="32" />
    <uses-permission
        android:name="android.permission.WRITE_EXTERNAL_STORAGE"
        android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <!-- <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" /> -->
    <uses-permission android:name="com.android.vending.BILLING" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.USE_BIOMETRIC" />
    <uses-permission android:name="android.permission.USE_FINGERPRINT" />
    <permission android:name="${PKG}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" android:protectionLevel="signature" />
    <uses-permission android:name="${PKG}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" />
${extra}
    <application android:name=".MainApplication" android:allowBackup="true" />
</manifest>
`;

const problemsOf = (xml) => permissionProblems(usesPermissions(xml), appJson, manifestPackage(xml));

describe('Android permissions in the merged manifest (C9)', () => {
  it('lists every uses-permission with its maxSdkVersion, skipping comments and <permission>', () => {
    const perms = usesPermissions(manifest());
    expect(perms.map((p) => p.name)).toEqual([
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.INTERNET',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.VIBRATE',
      'com.android.vending.BILLING',
      'android.permission.ACCESS_NETWORK_STATE',
      'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
      'android.permission.WAKE_LOCK',
      'android.permission.USE_BIOMETRIC',
      'android.permission.USE_FINGERPRINT',
      `${PKG}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
    ]);
    expect(perms.find((p) => p.name.endsWith('READ_EXTERNAL_STORAGE')).maxSdkVersion).toBe(32);
    expect(perms.find((p) => p.name.endsWith('CAMERA')).maxSdkVersion).toBeNull();
    expect(manifestPackage(manifest())).toBe(PKG);
  });

  it('reads uses-permission-sdk-23 and ignores a source manifest\'s tools:node="remove" entries', () => {
    const xml = manifest(
      '    <uses-permission-sdk-23 android:name="android.permission.VIBRATE" />\n    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove" />',
    );
    const perms = usesPermissions(xml);
    expect(perms.filter((p) => p.element === 'uses-permission-sdk-23').map((p) => p.name)).toEqual(['android.permission.VIBRATE']);
    expect(perms.map((p) => p.name)).not.toContain('android.permission.SYSTEM_ALERT_WINDOW');
  });

  it('expects app.json\'s own permissions (CAMERA, RECORD_AUDIO) and the storage permissions capped at API 32', () => {
    const exp = expectedPermissions(appJson, PKG);
    const names = exp.map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.INTERNET']));
    expect(exp.find((e) => e.name === 'android.permission.READ_EXTERNAL_STORAGE').maxSdk).toBe(32);
    expect(exp.find((e) => e.name === 'android.permission.WRITE_EXTERNAL_STORAGE').maxSdk).toBe(32);
    expect(names).not.toContain(AD_ID);
    expect(names.some((n) => /READ_MEDIA_|FOREGROUND_SERVICE/.test(n))).toBe(false);
  });

  it('passes the expected set', () => {
    expect(problemsOf(manifest())).toEqual([]);
    expect(missingExpected(usesPermissions(manifest()), appJson, PKG)).toEqual([]);
  });

  it('reports AD_ID as a warning (F8), never as something to remove', () => {
    const p = problemsOf(manifest(`    <uses-permission android:name="${AD_ID}" />`));
    expect(p).toHaveLength(1);
    expect(p[0].level).toBe('warning');
    expect(p[0].text).toMatch(/Advertising ID .*F8; not removed/);
  });

  it('flags READ_MEDIA_*, blocked permissions and foreground service permissions as errors', () => {
    const p = problemsOf(
      manifest(
        [
          '    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
          '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
          '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
        ].join('\n'),
      ),
    );
    expect(p.every((x) => x.level === 'error')).toBe(true);
    expect(p.map((x) => x.name)).toEqual([
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    ]);
    expect(p[0].text).toMatch(/blockedPermissions/);
    expect(p[1].text).toMatch(/Photo and Video Permissions policy/);
  });

  it('flags storage permissions without the API 32 cap and any permission not in the expected set', () => {
    const uncapped = manifest().replace(/(READ_EXTERNAL_STORAGE"\s*)android:maxSdkVersion="32"/, '$1');
    expect(problemsOf(uncapped).map((x) => x.text)).toEqual([
      'android.permission.READ_EXTERNAL_STORAGE: expected maxSdkVersion <= 32, found none (every API level)',
    ]);
    const higher = manifest().replace(/(WRITE_EXTERNAL_STORAGE"\s*)android:maxSdkVersion="32"/, '$1android:maxSdkVersion="33"');
    expect(problemsOf(higher).map((x) => x.text)).toEqual(['android.permission.WRITE_EXTERNAL_STORAGE: expected maxSdkVersion <= 32, found 33']);
    const extra = problemsOf(manifest('    <uses-permission android:name="android.permission.READ_PHONE_STATE" />'));
    expect(extra.map((x) => x.text)).toEqual(['android.permission.READ_PHONE_STATE: not in the expected set (scripts/androidPermissions.js)']);
  });

  it('notes expected permissions that are absent without flagging them', () => {
    const fewer = manifest().replace('    <uses-permission android:name="android.permission.VIBRATE" />\n', '');
    expect(problemsOf(fewer)).toEqual([]);
    expect(missingExpected(usesPermissions(fewer), appJson, PKG).map((e) => e.name)).toEqual(['android.permission.VIBRATE']);
  });

  it('prints the list, exits 1 with ::warning:: on AD_ID and exits 0 on the expected set', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c9-perms-'));
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const summary = process.env.GITHUB_STEP_SUMMARY;
    delete process.env.GITHUB_STEP_SUMMARY;
    try {
      const ok = path.join(dir, 'ok.xml');
      fs.writeFileSync(ok, manifest());
      expect(main([ok])).toBe(0);
      const out = log.mock.calls.map((c) => c[0]).join('\n');
      expect(out).toContain('  android.permission.READ_EXTERNAL_STORAGE maxSdkVersion=32');
      log.mockClear();
      const ad = path.join(dir, 'ad.xml');
      fs.writeFileSync(ad, manifest(`    <uses-permission android:name="${AD_ID}" />`));
      expect(main([ad])).toBe(1);
      const adOut = log.mock.calls.map((c) => c[0]).join('\n');
      expect(adOut).toContain(`  ${AD_ID}  <- flagged`);
      expect(adOut).toMatch(/^::warning::Android permissions: com\.google\.android\.gms\.permission\.AD_ID: /m);
    } finally {
      log.mockRestore();
      if (summary !== undefined) process.env.GITHUB_STEP_SUMMARY = summary;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the android CI job runs it on the merged release manifest', () => {
  const wf = yaml.load(fs.readFileSync(path.join(ROOT, '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8'));
  const steps = wf.jobs.android.steps;
  const at = (name) => steps.findIndex((s) => s.name === name);

  it('after the build, gating since its first CI record', () => {
    const i = at('Android permissions in the merged manifest (C9)');
    expect(i).toBeGreaterThan(at('Assemble standalone test APK'));
    const step = steps[i];
    expect(step.run).toContain("-name AndroidManifest.xml -path '*merged_manifest*'");
    expect(step.run).toContain('node scripts/androidPermissions.js "$M"');
    // Gating since the first record (run 50210873953): a new permission fails the job.
    expect(step['continue-on-error']).toBeUndefined();
    expect(step.run).toContain('::error::merged release manifest not found');
    // The merger's blame lines are printed first and can never fail the step.
    expect(step.run).toMatch(/grep -A1 '\^uses-permission' "\$R" \| grep -v '\^--\$' \| sed 's\/\^\/  \/' \|\| true/);
  });
});
