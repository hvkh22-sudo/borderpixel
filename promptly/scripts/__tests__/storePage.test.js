/**
 * scripts/storePage.js and promptly-store-page.yml: what a push may write to the App Store page, the guards in
 * front of it, and that the check action needs no secret. Works on copies in a temporary folder, contacts nobody.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');

const { build, DEVICES, EAS_CLI_READ, PREVIEW_TYPES } = require('../storePage');

const ROOT = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(ROOT, '..');
const LOCALES = ['en-US', 'he'];
const PIXELS = { 'ios-6.9': [1320, 2868], 'ios-6.1': [1206, 2622], 'ios-13': [2064, 2752] };
const LINT_OK = 'Store configuration is valid';
const PUSH_OK = 'Store configuration is synced with the app stores';
const text = (locale, file) => fs.readFileSync(path.join(ROOT, 'store/metadata', locale, `${file}.txt`), 'utf8').trim();

/** A PNG of this size without a picture in it: the checks read only the header. */
function png(width, height, colorType = 2) {
  const u32 = (n) => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
  const chunk = (type, data) => Buffer.concat([u32(data.length), Buffer.from(type), data, u32(0)]);
  const header = Buffer.concat([u32(width), u32(height), Buffer.from([8, colorType, 0, 0, 0])]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', u32(0)), chunk('IEND', u32(0))]);
}

let root;
const put = (rel, data) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), data);
};
const remove = (rel) => fs.rmSync(path.join(root, rel), { recursive: true });
const read = (rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : null);
const page = (options) => build({ locales: LOCALES, shots: path.join(root, 'shots'), root, ...options });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'store-page-'));
  fs.cpSync(path.join(ROOT, 'store/metadata'), path.join(root, 'store/metadata'), { recursive: true });
  put('app.json', JSON.stringify({ expo: { version: '1.0.0' } }));
  for (const lang of ['en', 'he']) {
    for (const [size, px] of Object.entries(PIXELS)) for (const n of [1, 2, 3, 4, 5]) put(`shots/${lang}/${size}/0${n}.png`, png(...px));
  }
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('storePage.js: the page', () => {
  it('holds the approved texts and manual release, and nothing the founder declares by hand', () => {
    const { config, lines, problems } = page({ shots: undefined });
    expect(problems).toEqual([]);
    const { info, ...version } = config.apple;
    // Exact: no review contact, demo account, age rating (advisory) or categories.
    expect(version).toEqual({ version: '1.0.0', copyright: text('en-US', 'copyright'), release: { automaticRelease: false } });
    expect(Object.keys(info)).toEqual(LOCALES);
    for (const locale of LOCALES) {
      expect(info[locale]).toEqual({
        previews: expect.anything(),
        title: text(locale, 'name'),
        subtitle: text(locale, 'subtitle'),
        promoText: text(locale, 'promotional_text'),
        description: text(locale, 'description'),
        keywords: text(locale, 'keywords').split(','),
        supportUrl: text(locale, 'support_url'),
        marketingUrl: text(locale, 'marketing_url'),
        privacyPolicyUrl: text(locale, 'privacy_url'),
      });
    }
    // The summary goes to a public log: lengths, not the copyright owner's name.
    expect(lines.join('\n')).toMatch(/^en-US +name +\d+ of 30$/m);
    expect(lines.join('\n')).not.toContain(text('en-US', 'copyright'));
  });

  it('adds the screenshots per language and device, in the order of their numbers', () => {
    const { config, lines, problems } = page();
    expect(problems).toEqual([]);
    const five = (lang, size) => [1, 2, 3, 4, 5].map((n) => `shots/${lang}/${size}/0${n}.png`);
    for (const [locale, lang] of [['en-US', 'en'], ['he', 'he']]) {
      expect(config.apple.info[locale].screenshots).toEqual({
        APP_IPHONE_67: five(lang, 'ios-6.9'),
        APP_IPHONE_61: five(lang, 'ios-6.1'),
        APP_IPAD_PRO_3GEN_129: five(lang, 'ios-13'),
      });
    }
    expect(lines.filter((l) => l.endsWith('5 for iPhone 6.9-inch, 5 for iPhone 6.1-inch, 5 for iPad 13-inch'))).toHaveLength(2);
  });

  it('names a file that does not exist for every preview type: eas-cli then leaves the videos alone', () => {
    const { previews } = page().config.apple.info.he;
    expect(Object.keys(previews)).toEqual(PREVIEW_TYPES);
    for (const file of Object.values(previews)) expect(fs.existsSync(path.join(ROOT, file))).toBe(false);
  });

  const CLI = path.join(REPO, '.github/tools/eas-cli/node_modules/eas-cli');
  (fs.existsSync(CLI) ? it : it.skip)('is valid for the locked eas-cli (where it is installed; in CI the check action lints)', () => {
    const script = `const [cli, page] = process.argv.slice(1);
      const apple = require(require.resolve('@expo/apple-utils', { paths: [cli] }));
      const { validateConfig } = require(cli + '/build/metadata/config/validate.js');
      console.log(JSON.stringify([validateConfig(JSON.parse(page)), apple.ALL_PREVIEW_TYPES, Object.values(apple.ScreenshotDisplayType)]));`;
    const r = spawnSync(process.execPath, ['-e', script, CLI, JSON.stringify(page().config)], { encoding: 'utf8' });
    const [issues, previewTypes, screenshotTypes] = JSON.parse(r.stdout);
    expect(issues).toEqual([]);
    expect([...PREVIEW_TYPES].sort()).toEqual(previewTypes.sort());
    expect(screenshotTypes).toEqual(expect.arrayContaining(DEVICES.map((d) => d.type)));
    const command = (name) => fs.readFileSync(path.join(CLI, 'build/commands/metadata', `${name}.js`), 'utf8');
    expect(command('lint')).toContain(LINT_OK);
    expect(command('push')).toContain(PUSH_OK);
  });
});

describe('storePage.js: the guards', () => {
  const meta = (file) => `store/metadata/${file}`;
  it.each([
    ['a missing text', () => remove(meta('he/subtitle.txt')), 'he/subtitle.txt is missing or empty'],
    ['a text that is too long', () => put(meta('en-US/name.txt'), 'x'.repeat(31)), 'en-US/name.txt has 31 characters, App Store Connect takes 30'],
    ['a placeholder', () => put(meta('en-US/promotional_text.txt'), 'New: [CHANGE]'), 'promotional_text.txt still has a placeholder: [CHANGE]'],
    ['a web address that is not https', () => put(meta('he/support_url.txt'), 'http://a.b/c'), 'he/support_url.txt is not one https:// address'],
    ['a missing copyright', () => put(meta('en-US/copyright.txt'), ''), 'en-US/copyright.txt is missing or empty'],
    ['a translation nobody approved', () => put(meta('he/review-status.md'), '**Native review pending**'), 'he: not approved yet'],
    ['an update (What\'s New would be overwritten)', () => put('app.json', '{"expo":{"version":"1.0.1"}}'), 'app.json is at version 1.0.1'],
    ['a wrong pixel size', () => put('shots/en/ios-13/02.png', png(2048, 2732)), 'en-US iPad 13-inch: 02.png: 2048x2732 is not an accepted size'],
    ['an alpha channel', () => put('shots/en/ios-6.9/02.png', png(1320, 2868, 6)), 'en-US iPhone 6.9-inch: 02.png: 1320x2868 has an alpha channel'],
    ['another format named .png', () => put('shots/he/ios-6.1/02.png', 'JFIF'), 'he iPhone 6.1-inch: 02.png: not a PNG'],
    ['another file in the folder', () => put('shots/he/ios-6.1/06.jpg', 'JFIF'), 'he iPhone 6.1-inch: 06.jpg: not a .png file'],
    ['a device without screenshots', () => remove('shots/he/ios-13'), 'he iPad 13-inch: 0 file(s), the store needs at least 1'],
    ['more than 10 per device', () => [6, 7, 8, 9, 10, 11].forEach((n) => put(`shots/en/ios-6.9/${n}.png`, png(1320, 2868))), 'en-US iPhone 6.9-inch: 11 file(s), the store takes at most 10'],
  ])('refuse %s', (_what, breakIt, message) => {
    breakIt();
    expect(page().problems).toEqual([expect.stringContaining(message)]);
  });

  it('refuse every language whose review is still open, and one that does not exist', () => {
    const open = fs.readdirSync(path.join(ROOT, 'store/metadata')).filter((l) => /native review pending/i.test(read(meta(`${l}/review-status.md`)) ?? ''));
    for (const locale of open) expect(page({ locales: [locale], shots: undefined }).problems).toEqual([expect.stringContaining(`${locale}: not approved yet`)]);
    expect(page({ locales: ['en-US', 'xx'] }).problems).toEqual([expect.stringContaining('xx: there is no folder')]);
    expect(page({ locales: ['en-US', '../metadata/he'] }).problems).toEqual([expect.stringContaining('there is no folder')]);
  });

  /** The command line on a copy, with an older page lying around. */
  const cli = (...args) => {
    fs.cpSync(path.join(ROOT, 'scripts'), path.join(root, 'scripts'), { recursive: true });
    put('store.config.json', 'older page');
    const r = spawnSync(process.execPath, ['scripts/storePage.js', ...args], { cwd: root, encoding: 'utf8' });
    return { status: r.status, errors: r.stdout.split('\n').filter((l) => l.startsWith('::error::')), config: read('store.config.json') };
  };
  const NAME = text('en-US', 'name');

  it('let a push through with the exact App Store name and a real bundle id', () => {
    const r = cli('--shots=shots', '--push', `--app-name=${NAME}`, '--bundle-id=com.example.app');
    expect(r).toMatchObject({ status: 0, errors: [] });
    expect(JSON.parse(r.config)).toEqual(page().config);
  });

  it.each([
    ['no name', '', 'com.example.app', '::error::app_name is ""'],
    ['the name in other letters', NAME.toLowerCase(), 'com.example.app', '::error::app_name is'],
    ['the name and one more sign', `${NAME}.`, 'com.example.app', '::error::app_name is'],
    // Not the app's own placeholder id: rename.js writes the real id over that one, here too.
    ['a placeholder bundle id', NAME, 'com.example.placeholder', '::error::bundle_id is "com.example.placeholder"'],
    ['no bundle id', NAME, '', '::error::bundle_id is ""'],
  ])('stop a push with %s, and leave no page behind', (_what, name, bundleId, message) => {
    expect(cli('--push', `--app-name=${name}`, `--bundle-id=${bundleId}`)).toEqual({ status: 1, errors: [expect.stringContaining(message)], config: null });
  });
});

describe('promptly-store-page.yml', () => {
  const PUSH_ONLY = "steps.req.outputs.action == 'push'";
  const source = fs.readFileSync(path.join(REPO, '.github/workflows/promptly-store-page.yml'), 'utf8');
  const workflow = yaml.load(source);
  const job = workflow.jobs['store-page'];
  const step = (name) => job.steps.find((s) => s.name?.startsWith(name));

  /** Runs one step as GitHub does, with stand-ins for the programs that would use the network. */
  const run = (name, { programs = {}, cwd = ROOT, ...env }) => {
    for (const [program, script] of Object.entries(programs)) {
      put(`bin/${program}`, `#!/bin/sh\n${script}\n`);
      fs.chmodSync(path.join(root, 'bin', program), 0o755);
    }
    put('output', '');
    const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step(name).run], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`, RUNNER_TEMP: root, GITHUB_OUTPUT: path.join(root, 'output'), ...env },
    });
    return { status: r.status, output: read('output') };
  };

  it('has no secret outside the push steps, and they come after the guards', () => {
    const rest = { ...workflow, jobs: { 'store-page': { ...job, steps: job.steps.filter((s) => s.if !== PUSH_ONLY) } } };
    expect(JSON.stringify(rest)).not.toMatch(/secrets/i);
    const guard = job.steps.findIndex((s) => /storePage\.js/.test(s.run ?? ''));
    expect(job.steps[guard].if).toBeUndefined();
    expect(guard).toBeLessThan(job.steps.findIndex((s) => s.if === PUSH_ONLY));
  });

  it('only reads the repository, pins its actions, hides account names and removes the key', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(Object.keys(workflow.jobs)).toEqual(['store-page']);
    expect(job.permissions).toBeUndefined();
    for (const s of job.steps.filter((x) => x.uses)) expect(s.uses).toMatch(/^actions\/[\w-]+@[0-9a-f]{40}$/);
    for (const s of job.steps.filter((x) => x.run)) expect(s.run).not.toContain('${{'); // values reach the shell as env only
    for (const s of job.steps.filter((x) => /eas (init|metadata:push)/.test(x.run ?? ''))) expect(s.run).toContain('redact.py');
    expect(job.steps.at(-1)).toMatchObject({ if: 'always()', run: 'rm -f "$RUNNER_TEMP/asc_key.p8"' });
  });

  it('can never send the app to App Review', () => {
    expect(source).not.toMatch(/submit/i);
  });

  it('uses the eas-cli version whose behaviour storePage.js relies on, and sends Expo no usage data', () => {
    const locked = JSON.parse(fs.readFileSync(path.join(REPO, '.github/tools/eas-cli/package.json'), 'utf8')).dependencies['eas-cli'];
    expect(locked).toBe(EAS_CLI_READ);
    expect(workflow.env).toEqual({ EAS_CLI: EAS_CLI_READ, DISABLE_EAS_ANALYTICS: '1' });
  });

  it('is started by a request file, and reads every field of it', () => {
    expect(workflow.on.push.paths).toEqual(['.github/store-page-request.json']);
    const { _comment, request, ...fields } = JSON.parse(fs.readFileSync(path.join(REPO, '.github/store-page-request.json'), 'utf8'));
    expect(Object.keys(fields)).toEqual(['action', 'bundle_id', 'app_name', 'locales', 'screenshots_run']);
    expect(['check', 'push']).toContain(fields.action); // a real push stays committed until the next request
    for (const field of Object.keys(fields)) expect(step('Read the request').run).toContain(`jq -r '.${field} // `);
  });

  const REQUEST = { EVENT: 'workflow_dispatch', IN_ACTION: 'check', IN_BUNDLE: '', IN_NAME: '', IN_LOCALES: '', IN_SHOTS: '' };
  const NAME = `-A "name" with $HOME & 'signs': <<EOF`;

  it('passes a well-formed request on, and the name to the guard as one word', () => {
    expect(run('Read the request', REQUEST)).toEqual({ status: 0, output: 'action=check\nbundle=\nname=\nlocales=en-US,he\nshots=\n' });
    const push = { ...REQUEST, IN_ACTION: 'push', IN_BUNDLE: 'com.example.app', IN_NAME: NAME, IN_LOCALES: 'he', IN_SHOTS: '20123456789' };
    expect(run('Read the request', push)).toEqual({ status: 0, output: `action=push\nbundle=com.example.app\nname=${NAME}\nlocales=he\nshots=20123456789\n` });
    run('Build the page', { programs: { node: 'printf "%s\\n" "$@" > "$RUNNER_TEMP/args"' }, ACTION: 'push', BUNDLE_ID: 'com.example.app', APP_NAME: NAME, LOCALES: 'he', SHOTS: '7' });
    expect(read('args')).toBe(`scripts/storePage.js\n--locales=he\n--shots=store-assets/out\n--push\n--app-name=${NAME}\n--bundle-id=com.example.app\n`);
  });

  it.each([
    { IN_ACTION: 'release' },
    { IN_ACTION: 'check\naction=push' },
    { IN_ACTION: 'push' },
    { IN_ACTION: 'push', IN_BUNDLE: 'com.example.app' },
    { IN_ACTION: 'push', IN_NAME: 'A name' },
    { IN_BUNDLE: 'com.example.app; id' },
    { IN_NAME: 'Two\nlines' },
    { IN_LOCALES: 'en-US he' },
    { IN_LOCALES: 'he\nshots=1' },
    { IN_SHOTS: '1/../2' },
  ])('refuses the request %j before anything is passed on', (inputs) => {
    expect(run('Read the request', { ...REQUEST, ...inputs })).toEqual({ status: 1, output: '' });
  });

  const SHOTS_RUN = '.github/workflows/promptly-store-screenshots.yml';
  it.each([
    [`echo "${SHOTS_RUN} success me/repo"`, 0],
    [`echo "${SHOTS_RUN} failure me/repo"`, 1],
    [`echo "${SHOTS_RUN} success fork/repo"`, 1],
    ['echo ".github/workflows/promptly-ci.yml success me/repo"', 1],
    ['exit 1', 1],
  ])('takes screenshots only from a successful screenshots run of this repository: %s', (gh, status) => {
    expect(run('Check that screenshots_run', { programs: { gh }, GITHUB_REPOSITORY: 'me/repo', RUN: '7' }).status).toBe(status);
  });

  it('gives a changed screenshot a new name, because eas-cli compares only name and size, and keeps the order', () => {
    const names = (first) => {
      fs.rmSync(path.join(root, 'store-assets'), { recursive: true, force: true });
      put('store-assets/out/en/ios-6.9/01.png', first);
      put('store-assets/out/en/ios-6.9/02.png', 'second');
      expect(run("Put each screenshot's checksum", { cwd: root }).status).toBe(0);
      return fs.readdirSync(path.join(root, 'store-assets/out/en/ios-6.9')).sort();
    };
    const [before, same, after] = [names('old'), names('old'), names('new')];
    expect(before).toEqual([expect.stringMatching(/^01-\d+\.png$/), expect.stringMatching(/^02-\d+\.png$/)]);
    expect(same).toEqual(before);
    expect(after).toEqual([expect.not.stringContaining(before[0]), before[1]]);
  });

  it.each([
    ['Check the page', LINT_OK, 0],
    ['Check the page', 'Configuration is not valid', 1],
    ['Write the page', PUSH_OK, 0],
    ['Write the page', 'Store configuration upload encountered an error.', 1],
  ])('%s: eas-cli ends with 0 either way, so its line "%s" decides', (name, line, status) => {
    expect(run(name, { programs: { eas: `echo "${line}"` } }).status).toBe(status);
  });

  it('pushes twice: eas-cli creates a new language without its texts and fills them the second time', () => {
    run('Write the page', { programs: { eas: `echo "$@" >> "$RUNNER_TEMP/calls"; echo "${PUSH_OK}"` } });
    expect(read('calls')).toBe('metadata:push --profile testflight --non-interactive\n'.repeat(2));
  });
});
