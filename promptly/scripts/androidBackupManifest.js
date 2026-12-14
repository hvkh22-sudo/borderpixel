/**
 * B121: the Android backup settings in the generated manifest match app.json and the backup
 * disclosure (docs/launch/data-safety-android.md, "Android backup": kept on, Android's default
 * Auto Backup rules).
 *
 * The manifest exists only after `expo prebuild` (android/ is generated and git-ignored), so the
 * android CI job runs this on the runner:
 *   node scripts/androidBackupManifest.js <AndroidManifest.xml> [<res dir>]
 * It prints allowBackup, fullBackupContent and dataExtractionRules (and the rule files they name,
 * when a res dir is given) and exits 1 when they disagree with app.json or the disclosure.
 * The Jest test (scripts/__tests__/androidBackupManifest.test.js) runs the same comparison on
 * fixtures and the real app.json.
 */
const fs = require('fs');
const path = require('path');

const ATTRS = ['allowBackup', 'fullBackupContent', 'dataExtractionRules'];

/** The `<application ...>` start tag's backup attributes; null for an attribute that is absent. */
function backupSettings(manifestXml) {
  const tag = /<application\b[^>]*>/.exec(manifestXml);
  if (!tag) throw new Error('no <application> element in the manifest');
  const out = {};
  for (const a of ATTRS) {
    const m = new RegExp(`\\sandroid:${a}\\s*=\\s*"([^"]*)"`).exec(tag[0]);
    out[a] = m ? m[1] : null;
  }
  return out;
}

/** What app.json asks for: Expo writes `android.allowBackup` (default true) into the manifest. */
function expectedFromAppJson(appJson) {
  const allow = appJson?.expo?.android?.allowBackup;
  return { allowBackup: allow === undefined ? true : allow === true };
}

/**
 * Problems with the manifest's backup settings, compared with app.json and with the disclosure,
 * which says backup is on with Android's default rules (no custom include/exclude files).
 */
function backupProblems(settings, appJson) {
  const out = [];
  // Android treats a missing allowBackup as true.
  const effective = settings.allowBackup === null ? true : settings.allowBackup === 'true';
  const expected = expectedFromAppJson(appJson).allowBackup;
  if (effective !== expected) out.push(`allowBackup is ${effective} in the manifest but ${expected} in app.json`);
  if (!effective) out.push('allowBackup is off, but data-safety-android.md discloses backup as kept on');
  for (const a of ['fullBackupContent', 'dataExtractionRules']) {
    const v = settings[a];
    // fullBackupContent="false" also turns Auto Backup off on Android 6-11.
    if (v === 'false') out.push(`${a}="false" turns Auto Backup off, but the disclosure says it is on`);
    else if (v !== null)
      out.push(`${a} is set (${v}): custom backup rules, but the disclosure describes Android's default rules; update data-safety-android.md and this check together`);
  }
  return out;
}

/** `@xml/name` → <resDir>/xml/name.xml, or null for any other value. */
function ruleFile(value, resDir) {
  const m = /^@xml\/([\w.]+)$/.exec(value ?? '');
  return m && resDir ? path.join(resDir, 'xml', `${m[1]}.xml`) : null;
}

function main(argv) {
  const [manifestPath, resDir] = argv;
  if (!manifestPath) {
    console.error('usage: androidBackupManifest.js <AndroidManifest.xml> [<res dir>]');
    return 2;
  }
  const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
  const settings = backupSettings(fs.readFileSync(manifestPath, 'utf8'));
  console.log(`--- Android backup settings in ${manifestPath}`);
  for (const a of ATTRS) console.log(`  android:${a} = ${settings[a] === null ? '(not set)' : settings[a]}`);
  console.log(`  app.json android.allowBackup = ${appJson?.expo?.android?.allowBackup ?? '(not set: Expo default true)'}`);
  for (const a of ['fullBackupContent', 'dataExtractionRules']) {
    const f = ruleFile(settings[a], resDir);
    if (!f) continue;
    console.log(`  ${a} rules (${f}):`);
    console.log(fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/^/gm, '    ') : '    (file missing)');
  }
  const problems = backupProblems(settings, appJson);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const rows = ATTRS.map((a) => `| \`android:${a}\` | ${settings[a] === null ? '(not set)' : `\`${settings[a]}\``} |`);
    fs.appendFileSync(
      summary,
      [`### Android backup settings (${path.basename(path.dirname(manifestPath))} manifest)`, '', '| Attribute | Value |', '|---|---|', ...rows, '',
        problems.length ? problems.map((p) => `- MISMATCH: ${p}`).join('\n') : '- Matches app.json and data-safety-android.md', '', ''].join('\n'),
    );
  }
  if (problems.length) {
    for (const p of problems) console.log(`::error::Android backup: ${p}`);
    return 1;
  }
  console.log('Android backup settings match app.json and data-safety-android.md (on, default rules).');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { backupSettings, expectedFromAppJson, backupProblems, ruleFile };
