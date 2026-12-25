/**
 * One-command rename for when the founder picks the final name (docs/launch/rename-checklist.md).
 * Dry run by default: prints what would change, file by file. `--write` applies it.
 *
 *   node scripts/rename.js --name "ReadyTake" --scheme readytake --id com.example.readytake [--write]
 *
 * Changes:
 *   - the visible name "Promptly" (whole word only: PromptlyMedia, promptly-media stay) in src/,
 *     app.json (iOS permission texts), locales, the store texts, the site pages, the image scripts
 *     and the E2E flows;
 *   - app.json: name, scheme, iOS bundle id and Android package;
 *   - CI, E2E and server/wrangler.toml: the app id and promptly:// links, and the Xcode project name
 *     (workspace, scheme, .app, process name) as Expo prebuild derives it from the name;
 *   - the backup export's file name (not its format, so older backups still import);
 *   - the tests that expect any of the above.
 * Internal identifiers (the native module, promptly.db, product ids, docs) are left alone on purpose. So is
 * the slug: it names the EAS project, which counts the build numbers. A new slug means a new project that
 * starts again at build 1, and App Store Connect refuses a build number it already has for the version.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const OLD_NAME = 'Promptly';
const OLD_SCHEME = 'promptly';
const OLD_ID = 'app.promptly.placeholder';

function validName(n) {
  // No apostrophe: the name is written inside single-quoted strings. A Latin letter: the Hebrew and
  // Arabic strings and the Xcode project name assume one.
  return typeof n === 'string' && /^[\p{L}\p{N}](?:[\p{L}\p{N} .-]{0,27}[\p{L}\p{N}])?$/u.test(n) && /[A-Za-z]/.test(n) && n !== OLD_NAME;
}
function validScheme(s) {
  return typeof s === 'string' && /^[a-z][a-z0-9+.-]{1,30}$/.test(s) && s !== OLD_SCHEME;
}
function validId(id) {
  return typeof id === 'string' && /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){1,}$/.test(id) && !/placeholder/.test(id);
}

/**
 * Whole-word visible-name replacement, case-sensitive: "PromptlyMedia" and "promptly-media" stay.
 * A hyphen before the name is allowed, because Hebrew attaches prefixes that way ("ב-Promptly"),
 * and so is a string escape ("\u200FPromptly", "\nPromptly").
 */
function replaceName(text, name) {
  return text.replace(/(?<=\\u[0-9a-fA-F]{4}|\\[nt]|(?<![\p{L}\p{N}_]))Promptly(?![\p{L}\p{N}_])/gu, name);
}
/** The Xcode project, scheme and product name `expo prebuild` derives from expo.name. */
function xcodeName(name) {
  return require('expo/config-plugins').IOSConfig.XcodeUtils.sanitizedName(name);
}
/** Where CI means the Xcode name (no spaces), not the visible one. Also matches "Promptly\.app" in a regex. */
function replaceXcodeName(text, project) {
  return text.replace(/(?<=-scheme |process == "|Reports\/)Promptly\b|\bPromptly(?=\\?\.xcworkspace|\\?\.xcodeproj|\\?\.app\b|-sim\b|\*|\[|-<date>)/g, project);
}
/** promptly-scripts-<date>.json, the file a user sees when exporting a backup. */
function replaceFilePrefix(text, scheme) {
  return text.split(`${OLD_SCHEME}-scripts-`).join(`${scheme.replace(/[^a-z0-9-]/g, '-')}-scripts-`);
}
function replaceIds(text, scheme, id) {
  return text.split(OLD_ID).join(id).replace(/(?<![\p{L}\p{N}_-])promptly(?=:\\?\/\\?\/)/gu, scheme);
}

function updateAppJson(json, { name, scheme, id }) {
  const app = JSON.parse(JSON.stringify(json));
  app.expo.name = name;
  app.expo.scheme = scheme;
  app.expo.ios = { ...app.expo.ios, bundleIdentifier: id };
  app.expo.android = { ...app.expo.android, package: id };
  return app;
}

function walk(dir, keep) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p, keep);
    return keep(p) ? [p] : [];
  });
}

const isTest = (p) => /__tests__|\.test\.[jt]sx?$/.test(p);

/** nameFiles carry the visible name (and maybe ids); ciFiles also carry the Xcode name. */
function targets() {
  const nameFiles = [
    ...walk(path.join(ROOT, 'src'), (p) => /\.(tsx?|json)$/.test(p) && !p.includes(`${path.sep}generated${path.sep}`)),
    ...walk(path.join(ROOT, 'locales'), (p) => p.endsWith('.json')),
    ...walk(path.join(ROOT, 'store'), (p) => p.endsWith('.txt')),
    ...walk(path.join(REPO, 'apps/promptly'), (p) => p.endsWith('.html')),
    ...walk(path.join(ROOT, '.maestro'), (p) => /\.(yaml|json)$/.test(p)),
    ...walk(path.join(ROOT, 'scripts'), (p) => /\.(py|sh)$/.test(p)),
  ];
  const ciFiles = [
    ...walk(path.join(REPO, '.github'), (p) => /\.(ya?ml|sh|py)$/.test(p)),
    // rename.test.js keeps the working name: it is what tests this script.
    ...walk(path.join(ROOT, 'scripts'), (p) => isTest(p) && /\.(js|json)$/.test(p) && path.basename(p) !== 'rename.test.js'),
    path.join(ROOT, 'scripts/store-screenshots/capture-intl.sh'),
    path.join(ROOT, 'server/wrangler.toml'),
  ].filter((p) => fs.existsSync(p));
  return { nameFiles: nameFiles.filter((p) => !ciFiles.includes(p)), ciFiles };
}

/** Log filters in the CI scripts that match the app by a piece of its id. */
function replaceIdFilters(text, id) {
  return text
    .split("'app.promptly'").join(`'${id}'`)
    .split('grep -i promptly').join(`grep -i -F ${id}`)
    .split('|promptly|').join(`|${id}|`);
}

function plan({ name, scheme, id }) {
  const { nameFiles, ciFiles } = targets();
  const project = xcodeName(name);
  const changes = [];
  for (const f of [...nameFiles, ...ciFiles]) {
    const before = fs.readFileSync(f, 'utf8');
    let after = ciFiles.includes(f) ? replaceXcodeName(replaceIdFilters(before, id), project) : before;
    after = replaceFilePrefix(replaceIds(replaceName(after, name), scheme, id), scheme);
    if (after !== before) changes.push({ file: f, after });
  }
  const appPath = path.join(ROOT, 'app.json');
  // Text first: the iOS permission strings and plugin options carry the name too.
  const app = updateAppJson(JSON.parse(replaceName(fs.readFileSync(appPath, 'utf8'), name)), { name, scheme, id });
  changes.push({ file: appPath, after: `${JSON.stringify(app, null, 2)}\n` });
  return changes;
}

function parseArgs(argv) {
  const out = { write: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write') out.write = true;
    else if (a === '--name' || a === '--scheme' || a === '--id') out[a.slice(2)] = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!validName(out.name)) throw new Error('--name: 1-29 letters, digits, spaces, dots or hyphens, with a Latin letter, not the working name');
  if (!validScheme(out.scheme)) throw new Error('--scheme: lowercase, starts with a letter, e.g. readytake');
  if (!validId(out.id)) throw new Error('--id: reverse-DNS in lowercase, e.g. com.example.readytake');
  return out;
}

module.exports = { replaceName, replaceIds, replaceXcodeName, replaceFilePrefix, xcodeName, updateAppJson, validName, validScheme, validId, parseArgs, targets, plan };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const current = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo.name;
  if (current !== OLD_NAME) throw new Error(`already renamed to "${current}": undo that first (git checkout), then run again`);
  const changes = plan(args);
  for (const c of changes) {
    const rel = path.relative(REPO, c.file);
    if (args.write) fs.writeFileSync(c.file, c.after);
    console.log(`${args.write ? 'changed' : 'would change'}: ${rel}`);
  }
  console.log(`Xcode project, scheme and .app: ${xcodeName(args.name)}`);
  console.log(`${changes.length} files. ${args.write ? 'Now run typecheck, tests and the full CI.' : 'Dry run: add --write to apply.'}`);
}
