/**
 * C9: the permissions the Android release build really declares, from the merged release manifest
 * (the app's manifest after Gradle merged every library's manifest into it), compared with what
 * app.json, data-safety-android.md section 4 and store-compliance C9 say.
 *
 * The merged manifest exists only after the Gradle build, so the android CI job runs this on the
 * runner (step "Android permissions in the merged manifest (C9)"):
 *   node scripts/androidPermissions.js <merged AndroidManifest.xml>
 * It prints every <uses-permission> (and <uses-permission-sdk-23>) with its maxSdkVersion and exits 1
 * when it finds:
 *   - com.google.android.gms.permission.AD_ID (printed as ::warning::: the Advertising ID answer in
 *     Play Console belongs to F8; this check never removes it),
 *   - READ_MEDIA_* (Play's Photo and Video Permissions policy) or FOREGROUND_SERVICE / FOREGROUND_SERVICE_*,
 *   - a permission app.json lists in android.blockedPermissions,
 *   - an expected permission with a maxSdkVersion bound (the legacy storage permissions, maxSdkVersion
 *     32) that is missing the bound or has a higher one,
 *   - any permission not in the expected set below.
 * Expected permissions that are absent are printed as a note only (fewer permissions is never a problem).
 *
 * The expected set is the list recorded on CI (promptly-ci run 50210873953, android job 154854786876,
 * commit 1ac6c46: 14 permissions, no AD_ID, no READ_MEDIA_*, no FOREGROUND_SERVICE_*), also in
 * data-safety-android.md section 4. The CI step gates since then: a new permission fails the job until
 * it is added here on purpose (and to the disclosure if it needs one).
 * The Jest test (scripts/__tests__/androidPermissions.test.js) runs the same comparison on fixtures.
 */
const fs = require('fs');
const path = require('path');

const AD_ID = 'com.google.android.gms.permission.AD_ID';
const STORAGE_MAX_SDK = 32;

/**
 * The permissions expected besides app.json's own android.permissions. `maxSdk` is an upper bound
 * the manifest's maxSdkVersion must have; `pkgSuffix` entries are prefixed with the manifest's package.
 */
const EXPECTED = [
  { name: 'android.permission.INTERNET', source: 'React Native, expo-video' },
  { name: 'android.permission.MODIFY_AUDIO_SETTINGS', source: 'expo-audio' },
  { name: 'android.permission.VIBRATE', source: 'expo-haptics' },
  { name: 'android.permission.READ_EXTERNAL_STORAGE', maxSdk: STORAGE_MAX_SDK, source: 'expo-media-library, expo-file-system' },
  { name: 'android.permission.WRITE_EXTERNAL_STORAGE', maxSdk: STORAGE_MAX_SDK, source: 'expo-media-library, expo-file-system' },
  { name: 'com.android.vending.BILLING', source: 'Google Play Billing (react-native-purchases)' },
  { name: 'android.permission.ACCESS_NETWORK_STATE', source: 'Google Play Billing (react-native-purchases)' },
  // androidx.biometric 1.1.0, through expo-secure-store (node_modules/expo-secure-store/android/build.gradle).
  // Normal permissions; the app never shows a biometric prompt.
  { name: 'android.permission.USE_BIOMETRIC', source: 'androidx.biometric (expo-secure-store)' },
  { name: 'android.permission.USE_FINGERPRINT', source: 'androidx.biometric (expo-secure-store)' },
  // Normal permission; the declaring library is not identified from node_modules (the CI step prints the
  // manifest-merger blame lines for every permission to find it).
  { name: 'android.permission.WAKE_LOCK', source: 'androidx.media3:media3-exoplayer 1.11.1 via expo-video (CI blame, run 50214917761)' },
  // expo-application depends on com.android.installreferrer:installreferrer:2.2, which declares it.
  { name: 'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE', source: 'expo-application (installreferrer 2.2)' },
  // androidx.core declares and uses <package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION for its receivers.
  { pkgSuffix: '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION', source: 'androidx.core' },
];

const full = (p) => (p.includes('.') ? p : `android.permission.${p}`);
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};

/** The manifest's package attribute (the merged manifest always has one), or null. */
function manifestPackage(manifestXml) {
  const tag = /<manifest\b[^>]*>/.exec(manifestXml);
  return tag ? attr(tag[0], 'package') : null;
}

/**
 * Every <uses-permission> and <uses-permission-sdk-23>, in manifest order: { name, maxSdkVersion, element }.
 * Comments are skipped, and so are tools:node="remove" entries (a source manifest's removals).
 */
function usesPermissions(manifestXml) {
  const xml = manifestXml.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  for (const m of xml.matchAll(/<(uses-permission(?:-sdk-23)?)\b[^>]*>/g)) {
    if (attr(m[0], 'tools:node') === 'remove') continue;
    const name = attr(m[0], 'android:name');
    if (!name) continue;
    const max = attr(m[0], 'android:maxSdkVersion');
    out.push({ name, maxSdkVersion: max === null ? null : Number(max), element: m[1] });
  }
  return out;
}

/** The expected set for this app.json and package: [{ name, maxSdk?, source }]. */
function expectedPermissions(appJson, pkg) {
  const own = (appJson?.expo?.android?.permissions ?? []).map((p) => ({ name: full(p), source: 'app.json android.permissions' }));
  const libs = EXPECTED.filter((e) => e.name || pkg).map((e) => (e.pkgSuffix ? { name: `${pkg}${e.pkgSuffix}`, source: e.source } : e));
  const seen = new Set();
  return [...own, ...libs].filter((e) => !seen.has(e.name) && seen.add(e.name));
}

/**
 * Problems: [{ level: 'warning' | 'error', name, text }]. AD_ID is a warning (a Play Console answer,
 * F8); every other finding is an error. Both make the script exit 1.
 */
function permissionProblems(perms, appJson, pkg) {
  const expected = new Map(expectedPermissions(appJson, pkg).map((e) => [e.name, e]));
  const blocked = new Set((appJson?.expo?.android?.blockedPermissions ?? []).map(full));
  const out = [];
  for (const p of perms) {
    const short = p.name.replace(/^android\.permission\./, '');
    const add = (level, text) => out.push({ level, name: p.name, text: `${p.name}: ${text}` });
    if (p.name === AD_ID) {
      add('warning', 'Advertising ID permission merged in (answer the Advertising ID declaration in Play Console, F8; not removed by this check)');
      continue;
    }
    if (blocked.has(p.name)) add('error', 'listed in app.json android.blockedPermissions, but present in the merged manifest');
    if (/^READ_MEDIA_/.test(short)) add('error', "READ_MEDIA_* falls under Play's Photo and Video Permissions policy (data-safety-android.md section 4)");
    else if (/^FOREGROUND_SERVICE(_|$)/.test(short)) add('error', 'foreground service permission: needs a Play foreground service declaration');
    const e = expected.get(p.name);
    if (!e) {
      if (!blocked.has(p.name) && !/^(READ_MEDIA_|FOREGROUND_SERVICE)/.test(short)) add('error', 'not in the expected set (scripts/androidPermissions.js)');
      continue;
    }
    if (e.maxSdk !== undefined && (p.maxSdkVersion === null || !(p.maxSdkVersion <= e.maxSdk)))
      add('error', `expected maxSdkVersion <= ${e.maxSdk}, found ${p.maxSdkVersion === null ? 'none (every API level)' : p.maxSdkVersion}`);
  }
  return out;
}

/** Expected permissions the manifest does not declare (a note, never a problem). */
function missingExpected(perms, appJson, pkg) {
  const have = new Set(perms.map((p) => p.name));
  return expectedPermissions(appJson, pkg).filter((e) => !have.has(e.name));
}

function main(argv) {
  const [manifestPath] = argv;
  if (!manifestPath) {
    console.error('usage: androidPermissions.js <merged AndroidManifest.xml>');
    return 2;
  }
  const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
  const xml = fs.readFileSync(manifestPath, 'utf8');
  const pkg = manifestPackage(xml);
  const perms = usesPermissions(xml);
  const problems = permissionProblems(perms, appJson, pkg);
  const missing = missingExpected(perms, appJson, pkg);
  const flagged = new Set(problems.map((p) => p.name));
  const maxText = (p) => (p.maxSdkVersion === null ? '' : ` maxSdkVersion=${p.maxSdkVersion}`);
  console.log(`--- Android permissions in ${manifestPath} (${perms.length})`);
  for (const p of perms) console.log(`  ${p.name}${maxText(p)}${p.element === 'uses-permission' ? '' : ` (${p.element})`}${flagged.has(p.name) ? '  <- flagged' : ''}`);
  for (const e of missing) console.log(`  note: expected but not declared: ${e.name} (${e.source})`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const rows = perms.map((p) => `| \`${p.name}\` | ${p.maxSdkVersion ?? ''} | ${flagged.has(p.name) ? 'FLAGGED' : 'expected'} |`);
    fs.appendFileSync(
      summary,
      ['### Android permissions (merged release manifest, C9)', '', '| Permission | maxSdkVersion | Check |', '|---|---|---|', ...rows, '',
        ...(problems.length ? problems.map((p) => `- ${p.level.toUpperCase()}: ${p.text}`) : ['- Matches the expected set']), '', ''].join('\n'),
    );
  }
  for (const p of problems) console.log(`::${p.level}::Android permissions: ${p.text}`);
  if (problems.length) return 1;
  console.log('Android permissions match the expected set (scripts/androidPermissions.js); no AD_ID, READ_MEDIA_* or FOREGROUND_SERVICE_*.');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { AD_ID, EXPECTED, manifestPackage, usesPermissions, expectedPermissions, permissionProblems, missingExpected, main };
