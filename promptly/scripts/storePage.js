/**
 * Builds store.config.json for EAS Metadata (`eas metadata:push`): the App Store product page from
 * store/metadata/<locale>/ and, optionally, the framed screenshots of a promptly-store-screenshots run.
 * Used by promptly-store-page.yml; docs/launch/store-page-push.md says what a push overwrites.
 *
 *   node scripts/storePage.js [--locales en-US,he] [--shots DIR] [--push --app-name NAME --bundle-id ID]
 *
 * --shots DIR  DIR/<language>/<ios-6.9 | ios-6.1 | ios-13>/NN.png: what frame.py writes (store-assets/out) and
 *              the artifact promptly-store-screenshots-framed holds. NN is the order of the screenshot manifest.
 * --push       also check the founder's two choices in the request: the App Store name and the bundle id.
 *
 * Prints a summary. On a problem: one ::error:: line each, exit 1 and no store.config.json.
 * Never in the file: review contact, demo account, age rating (personal data, the founder's own declarations)
 * and categories (store/categories.md: the founder picks them in App Store Connect).
 */
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');

const { RULES, pngInfo, setProblems } = require('./store-screenshots/checkShots');
const { validBundleId } = require('./testflightConfig');

const ROOT = path.resolve(__dirname, '..');

/**
 * The eas-cli whose source was read for the rules below (metadata/apple, @expo/apple-utils). A push there:
 *  - empties every text the file leaves out, so all texts are required;
 *  - deletes every app preview video the file does not list (see PREVIEW_TYPES);
 *  - on an update writes "Bug fixes and improved stability" over What's New and turns phased release off, so
 *    this script stops unless app.json is at the first version.
 * Read them again before changing .github/tools/eas-cli; a test compares the two versions.
 */
const EAS_CLI_READ = '27.11.0';
const FIRST_VERSION = /^1\.0(\.0)?$/;

/** store/metadata file → [store config key, App Store Connect's limit in characters]. */
const TEXTS = {
  name: ['title', 30],
  subtitle: ['subtitle', 30],
  promotional_text: ['promoText', 170],
  description: ['description', 4000],
  keywords: ['keywords', 100],
  support_url: ['supportUrl', 255],
  marketing_url: ['marketingUrl', 255],
  privacy_url: ['privacyPolicyUrl', 255],
};
/** [CHANGE], <name>, {{name}}, TODO:, ... (TODO needs the colon: "todo" is a word in Spanish and Portuguese). */
const PLACEHOLDER = /\[[^\]\n]+\]|<[^<>\n]+>|\{\{|\bTODO:|\b(?:TBD|FIXME|XXX)\b|placeholder|lorem ipsum|example\.(?:com|org)/i;

/**
 * Apple's display types (ScreenshotDisplayType in @expo/apple-utils) and the framed size each one takes. The
 * 6.9-inch iPhone has no type of its own, it goes under 6.7. The 13-inch iPad is the 3rd generation 12.9-inch;
 * APP_IPAD_PRO_129, the example in the eas-cli schema, is the 2nd generation and does not take 2064x2752.
 * The 6.1-inch set is the "medium display" that Apple asks for (sizes table in store-screenshots/README.md).
 */
const DEVICES = [
  { type: 'APP_IPHONE_67', size: 'ios-6.9', label: 'iPhone 6.9-inch' },
  { type: 'APP_IPHONE_61', size: 'ios-6.1', label: 'iPhone 6.1-inch' },
  { type: 'APP_IPAD_PRO_3GEN_129', size: 'ios-13', label: 'iPad 13-inch' },
];

/** Every preview type eas-cli knows. An entry whose file does not exist makes it leave those videos alone. */
const PREVIEW_TYPES = (
  'IPHONE_35 IPHONE_40 IPHONE_47 IPHONE_55 IPHONE_58 IPHONE_61 IPHONE_65 IPHONE_67 ' +
  'IPAD_97 IPAD_105 IPAD_PRO_129 IPAD_PRO_3GEN_11 IPAD_PRO_3GEN_129 ' +
  'WATCH_SERIES_3 WATCH_SERIES_4 WATCH_SERIES_7 WATCH_SERIES_10 WATCH_ULTRA APPLE_TV APPLE_VISION_PRO DESKTOP'
).split(' ');
const KEEP_PREVIEWS = Object.fromEntries(PREVIEW_TYPES.map((t) => [t, 'videos-stay-as-they-are']));

const read = (root, rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8').trim() : '');
const length = (text) => [...text].length;

/** What is wrong with one text, or null. */
function textProblem(text, max, isUrl) {
  if (!text) return 'is missing or empty';
  if (length(text) > max) return `has ${length(text)} characters, App Store Connect takes ${max}`;
  if (isUrl && !/^https:\/\/\S+$/.test(text)) return 'is not one https:// address';
  const left = PLACEHOLDER.exec(text);
  return left ? `still has a placeholder: ${left[0]}` : null;
}

/** The screenshots of one language and device, in file-name order; wrong files are added to `problems`. */
function shotsOf(folder, size, label, problems) {
  const names = fs.existsSync(folder) ? fs.readdirSync(folder).sort() : [];
  const files = [];
  for (const name of names) {
    try {
      if (path.extname(name) !== '.png') throw new Error('not a .png file');
      files.push({ name, ...pngInfo(fs.readFileSync(path.join(folder, name))) });
    } catch (e) {
      problems.push(`${label}: ${name}: ${e.message}`);
    }
  }
  problems.push(...setProblems(files, RULES[size], { min: 1 }).errors.map((e) => `${label}: ${e}`));
  return names.map((name) => path.join(folder, name));
}

/** The store config, the summary lines and every problem found (empty: the page is ready). */
function build({ locales, shots, root = ROOT }) {
  const problems = [];
  const { version } = JSON.parse(read(root, 'app.json')).expo;
  if (!FIRST_VERSION.test(version)) {
    problems.push(`app.json is at version ${version}: this fills the page of the first version only (an update also needs What's New and phased release)`);
  }
  const copyright = read(root, `store/metadata/${locales[0]}/copyright.txt`);
  const bad = textProblem(copyright, 200);
  if (bad) problems.push(`store/metadata/${locales[0]}/copyright.txt ${bad}`);
  const lines = [`version ${version}, released by hand after approval, copyright ${length(copyright)} characters`];
  const info = {};
  for (const locale of locales) {
    const dir = `store/metadata/${locale}`;
    if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(locale) || !fs.existsSync(path.join(root, dir))) {
      problems.push(`${locale}: there is no folder store/metadata/${locale}`);
      continue;
    }
    if (/native review pending/i.test(read(root, `${dir}/review-status.md`))) {
      problems.push(`${locale}: not approved yet, ${dir}/review-status.md says "native review pending"`);
    }
    info[locale] = { previews: KEEP_PREVIEWS };
    const line = (what, value) => lines.push(`${locale.padEnd(5)}  ${what.padEnd(16)}  ${value}`);
    for (const [file, [key, max]] of Object.entries(TEXTS)) {
      const text = read(root, `${dir}/${file}.txt`);
      const problem = textProblem(text, max, file.endsWith('_url'));
      if (problem) problems.push(`${dir}/${file}.txt ${problem}`);
      info[locale][key] = key === 'keywords' ? text.split(',') : text;
      line(file, `${length(text)} of ${max}`);
    }
    if (!shots) {
      line('screenshots', 'not in this run (those in App Store Connect stay)');
      continue;
    }
    const lang = locale.split('-')[0];
    const sets = DEVICES.map(({ type, size, label }) => {
      const files = shotsOf(path.join(shots, lang, size), size, `${locale} ${label}`, problems);
      return { type, label, files: files.map((f) => path.relative(root, f)) };
    });
    info[locale].screenshots = Object.fromEntries(sets.map((s) => [s.type, s.files]));
    line('screenshots', sets.map((s) => `${s.files.length} for ${s.label}`).join(', '));
  }
  const apple = { version, copyright, release: { automaticRelease: false }, info };
  return { config: { configVersion: 0, apple }, lines, problems };
}

/** A push needs the founder's two choices spelled out in the request, before any secret is used. */
function pushProblems({ appName, bundleId }, root = ROOT) {
  const problems = [];
  const name = read(root, 'store/metadata/en-US/name.txt');
  if (!appName || appName !== name) {
    problems.push(`app_name is "${appName ?? ''}" but store/metadata/en-US/name.txt says "${name}": a push needs the App Store name the founder chose, the same in both, letter for letter`);
  }
  if (!validBundleId(bundleId)) problems.push(`bundle_id is "${bundleId ?? ''}": a push needs the real bundle id of the app, not the placeholder`);
  return problems;
}

module.exports = { build, pushProblems, DEVICES, EAS_CLI_READ, PREVIEW_TYPES, TEXTS };

if (require.main === module) {
  const out = path.join(ROOT, 'store.config.json');
  fs.rmSync(out, { force: true }); // a failed run must not leave an older page behind
  const { values } = parseArgs({
    options: {
      locales: { type: 'string', default: 'en-US,he' },
      shots: { type: 'string' },
      push: { type: 'boolean' },
      'app-name': { type: 'string' },
      'bundle-id': { type: 'string' },
    },
  });
  const locales = [...new Set(values.locales.split(','))];
  const { config, lines, problems } = build({ locales, shots: values.shots && path.resolve(values.shots) });
  if (values.push) problems.push(...pushProblems({ appName: values['app-name'], bundleId: values['bundle-id'] }));
  for (const l of [...lines, ...problems.map((p) => `::error::${p}`)]) console.log(l);
  if (problems.length) process.exit(1);
  fs.writeFileSync(out, `${JSON.stringify(config, null, 2)}\n`);
}
