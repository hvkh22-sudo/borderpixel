/**
 * One-command rename for when the founder picks the final name (docs/launch/rename-checklist.md).
 * Dry run by default: prints what would change, file by file. `--write` applies it.
 *
 *   node scripts/rename.js --name "ReadyTake" --scheme readytake --id com.example.readytake [--write]
 *
 * Changes:
 *   - the visible name "Promptly" (whole word only: PromptlyMedia, promptly-media stay) in the
 *     UI dictionaries, iOS permission texts, the sample scripts, the Home title constant, the
 *     store texts and the static site pages;
 *   - app.json: name, slug, scheme, iOS bundle id and Android package;
 *   - E2E and CI: the app id and promptly:// links.
 * Internal identifiers (the native module, file names, docs) are left alone on purpose.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const OLD_NAME = 'Promptly';
const OLD_SCHEME = 'promptly';
const OLD_ID = 'app.promptly.placeholder';

function validName(n) {
  return typeof n === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} .'-]{0,28}$/u.test(n) && n !== OLD_NAME;
}
function validScheme(s) {
  return typeof s === 'string' && /^[a-z][a-z0-9+.-]{1,30}$/.test(s) && s !== OLD_SCHEME;
}
function validId(id) {
  return typeof id === 'string' && /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){1,}$/.test(id) && !/placeholder/.test(id);
}

/**
 * Whole-word visible-name replacement, case-sensitive: "PromptlyMedia" and "promptly-media" stay.
 * A hyphen before the name is allowed, because Hebrew attaches prefixes that way ("ב-Promptly").
 */
function replaceName(text, name) {
  return text.replace(/(?<![\p{L}\p{N}_])Promptly(?![\p{L}\p{N}_])/gu, name);
}
function replaceIds(text, scheme, id) {
  return text.split(OLD_ID).join(id).replace(/(?<![\p{L}\p{N}_-])promptly:\/\//gu, `${scheme}://`);
}

function updateAppJson(json, { name, scheme, id }) {
  const app = JSON.parse(JSON.stringify(json));
  app.expo.name = name;
  app.expo.slug = scheme;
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

/** Files whose text is the visible name, and files that carry the app id or scheme. */
function targets() {
  const lang = ['en', 'he', 'es', 'pt', 'fr', 'de', 'ar'].map((l) => path.join(ROOT, 'src/localization', `${l}.ts`));
  const nameFiles = [
    ...lang,
    ...walk(path.join(ROOT, 'locales'), (p) => p.endsWith('.json')),
    path.join(ROOT, 'src/features/scripts/sample.ts'),
    ...walk(path.join(ROOT, 'src/features/scripts/templateLocales'), (p) => p.endsWith('.ts')),
    path.join(ROOT, 'src/services/config.ts'),
    ...walk(path.join(ROOT, 'store'), (p) => p.endsWith('.txt')),
    ...walk(path.join(REPO, 'apps/promptly'), (p) => p.endsWith('.html')),
  ].filter((p) => fs.existsSync(p));
  const idFiles = [
    ...walk(path.join(ROOT, '.maestro'), (p) => p.endsWith('.yaml')),
    ...walk(path.join(REPO, '.github'), (p) => /\.(ya?ml|sh|py)$/.test(p)),
  ];
  return { nameFiles, idFiles };
}

function plan({ name, scheme, id }) {
  const { nameFiles, idFiles } = targets();
  const changes = [];
  for (const f of new Set([...nameFiles, ...idFiles])) {
    const before = fs.readFileSync(f, 'utf8');
    let after = before;
    if (nameFiles.includes(f)) after = replaceName(after, name);
    if (idFiles.includes(f) || nameFiles.includes(f)) after = replaceIds(after, scheme, id);
    if (after !== before) changes.push({ file: f, after });
  }
  const appPath = path.join(ROOT, 'app.json');
  const app = updateAppJson(JSON.parse(fs.readFileSync(appPath, 'utf8')), { name, scheme, id });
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
  if (!validName(out.name)) throw new Error('--name: 1-29 letters, digits, spaces, dots, apostrophes or hyphens, not the working name');
  if (!validScheme(out.scheme)) throw new Error('--scheme: lowercase, starts with a letter, e.g. readytake');
  if (!validId(out.id)) throw new Error('--id: reverse-DNS in lowercase, e.g. com.example.readytake');
  return out;
}

module.exports = { replaceName, replaceIds, updateAppJson, validName, validScheme, validId, parseArgs };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const changes = plan(args);
  for (const c of changes) {
    const rel = path.relative(REPO, c.file);
    if (args.write) fs.writeFileSync(c.file, c.after);
    console.log(`${args.write ? 'changed' : 'would change'}: ${rel}`);
  }
  console.log(`${changes.length} files. ${args.write ? 'Now run typecheck, tests and the full CI.' : 'Dry run: add --write to apply.'}`);
}
