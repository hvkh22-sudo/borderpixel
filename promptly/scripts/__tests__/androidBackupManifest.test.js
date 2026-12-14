/**
 * B121: the backup comparison the android CI job runs on the generated manifest
 * (scripts/androidBackupManifest.js), on fixtures shaped like Expo's prebuild output and on the
 * real app.json and disclosure.
 */
const fs = require('fs');
const path = require('path');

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
