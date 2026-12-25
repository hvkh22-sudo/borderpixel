/**
 * The two store workflows (promptly-testflight.yml, promptly-play.yml): the request step is run as CI
 * runs it, and the steps after it are read for what an upload needs.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..', '..');
const GITHUB = path.resolve(ROOT, '..', '.github');
const UUID = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633d';

const STORES = [
  {
    name: 'testflight',
    job: 'testflight',
    request: 'testflight-request.json',
    secret: 'RC_IOS_KEY',
    base: { IN_ACTION: 'submit', IN_BUNDLE: 'com.example.app', IN_ASC: '6451234567' },
    file: { action: 'submit', bundle_id: 'com.example.app', asc_app_id: '6451234567' },
  },
  {
    name: 'play',
    job: 'play',
    request: 'play-request.json',
    secret: 'RC_ANDROID_KEY',
    base: { IN_PACKAGE: 'com.example.app', IN_SUBMIT: 'true' },
    file: { action: 'submit', package: 'com.example.app' },
  },
];

const load = (name) => yaml.load(fs.readFileSync(path.join(GITHUB, 'workflows', `promptly-${name}.yml`), 'utf8'));
const stepNamed = (job, start) => job.steps.find((s) => (s.name ?? '').startsWith(start));

/** Runs a step's script with bash as GitHub does, in a scratch copy of the directory layout. */
function runStep(script, env, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-step-'));
  fs.mkdirSync(path.join(dir, 'promptly'));
  fs.mkdirSync(path.join(dir, '.github'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, '.github', name), JSON.stringify(body));
  const out = path.join(dir, 'output');
  const genv = path.join(dir, 'env');
  fs.writeFileSync(out, '');
  fs.writeFileSync(genv, '');
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
    cwd: path.join(dir, 'promptly'),
    env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_ENV: genv, ...env },
    encoding: 'utf8',
  });
  const result = { code: r.status, log: r.stdout + r.stderr, output: fs.readFileSync(out, 'utf8'), env: fs.readFileSync(genv, 'utf8') };
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

describe.each(STORES)('promptly-$name.yml', ({ name, job: jobName, request, base, file, secret }) => {
  const wf = load(name);
  const job = wf.jobs[jobName];
  const req = job.steps.find((s) => s.id === 'req').run;
  // js-yaml reads the bare `on:` key as true.
  const inputs = (wf.on ?? wf[true]).workflow_dispatch.inputs;
  const byHand = (extra = {}) => runStep(req, { EVENT: 'workflow_dispatch', ...base, ...extra });
  const byPush = (extra = {}) => runStep(req, { EVENT: 'push' }, { [request]: { ...file, ...extra } });

  it('offers allow_no_purchases (off by default) and build_id by hand, and takes them from the request file', () => {
    expect(inputs.allow_no_purchases).toMatchObject({ type: 'boolean', default: false, required: false });
    expect(inputs.build_id).toMatchObject({ type: 'string', required: false });
    // Optional in the committed file (the step's defaults are tested below): a push that edits it starts
    // the workflow, so it is edited only for a real request, which may well set them.
    const { allow_no_purchases: allow = false, build_id: buildId = '' } = JSON.parse(fs.readFileSync(path.join(GITHUB, request), 'utf8'));
    expect(typeof allow).toBe('boolean');
    expect(typeof buildId).toBe('string');
  });

  it('passes both fields on, off and empty when left out', () => {
    for (const r of [byHand(), byPush()]) {
      expect(r.code).toBe(0);
      expect(r.output).toMatch(/^allow_no_purchases=false$/m);
      expect(r.output).toMatch(/^build_id=$/m);
      expect(r.env).toBe('');
    }
    for (const r of [byHand({ IN_ALLOW_NO_PURCHASES: 'true', IN_BUILD_ID: UUID }), byPush({ allow_no_purchases: true, build_id: UUID })]) {
      expect(r.code).toBe(0);
      expect(r.output).toMatch(/^allow_no_purchases=true$/m);
      expect(r.output).toContain(`build_id=${UUID}\n`);
      expect(r.env).toBe(`EAS_BUILD_ID=${UUID}\n`);
    }
  });

  it('refuses a build id that is not a UUID before it reaches the outputs', () => {
    for (const bad of ['latest', '--latest', `${UUID}\naction=check`, `${UUID} `, '1b4e28ba2fa14d3ba3f5ef19b5a7633d']) {
      for (const r of [byHand({ IN_BUILD_ID: bad }), byPush({ build_id: bad })]) {
        expect(r.code).toBe(1);
        expect(r.log).toContain('::error::build_id');
        expect(r.output).toBe('');
        expect(r.env).toBe('');
      }
    }
  });

  it('refuses build_id when nothing is uploaded, and a bad allow_no_purchases', () => {
    expect(byPush({ action: 'build', build_id: UUID }).code).toBe(1);
    expect(byPush({ allow_no_purchases: 'yes' }).code).toBe(1);
  });

  it('skips the build for build_id and still uploads', () => {
    const build = stepNamed(job, 'Build ');
    const upload = stepNamed(job, 'Upload to');
    expect(build.if).toContain("steps.req.outputs.build_id == ''");
    expect(upload.if).toBe("steps.req.outputs.action == 'submit'");
    expect(upload.run).toContain('--id "$EAS_BUILD_ID"');
  });

  it('says how to upload the same build again when the upload fails', () => {
    const hint = stepNamed(job, 'How to upload');
    expect(hint.if).toContain('failure()');
    const r = runStep(hint.run, { EAS_BUILD_ID: UUID });
    expect(r.log).toContain('build_id');
    expect(r.log).toContain(UUID);
  });

  it('shows that hint only when the upload step itself failed, not when the gate stopped the job', () => {
    const upload = stepNamed(job, 'Upload to');
    const hint = stepNamed(job, 'How to upload');
    expect(upload.id).toBe('upload');
    expect(hint.if).toBe("failure() && steps.upload.outcome == 'failure' && env.EAS_BUILD_ID != ''");
    expect(runStep(hint.run, { EAS_BUILD_ID: UUID }).log).toContain('If the store refused the build itself, a new build is needed');
  });

  // The config script tells an earlier build from a new one by EAS_BUILD_ID (buildEnv.js).
  it('has EAS_BUILD_ID at the config step only when build_id was given', () => {
    const apply = stepNamed(job, 'Apply the');
    expect({ ...wf.env, ...job.env, ...apply.env }).not.toHaveProperty('EAS_BUILD_ID');
    const writers = job.steps.filter((s) => /EAS_BUILD_ID=/.test(s.run ?? ''));
    expect(writers).toEqual([job.steps.find((s) => s.id === 'req'), stepNamed(job, 'Build ')]);
    expect(job.steps.indexOf(apply)).toBeLessThan(job.steps.indexOf(writers[1]));
  });

  it(`says on check whether ${secret} is set, without its value and without failing`, () => {
    const step = stepNamed(job, 'Say whether the RevenueCat key');
    expect(step.if).toBe("steps.req.outputs.action == 'check'");
    expect(step.env).toEqual({ RC_KEY: `\${{ secrets.${secret} }}` });
    for (const [value, said] of [['appl_AbCdEf123456', 'set'], ['', 'empty'], [' \n', 'empty']]) {
      const r = runStep(step.run, { RC_KEY: value });
      expect(r.code).toBe(0);
      expect(r.log.trim().split('\n')).toHaveLength(1);
      expect(r.log).toContain(`${secret}: ${said}`);
      expect(r.log).not.toContain('AbCdEf');
    }
  });

  it('tells the config step what is being done, before the build', () => {
    const apply = stepNamed(job, 'Apply the');
    expect(apply.env.ACTION).toBe('${{ steps.req.outputs.action }}');
    expect(apply.env.ALLOW_NO_PURCHASES).toBe('${{ steps.req.outputs.allow_no_purchases }}');
    expect(job.steps.indexOf(apply)).toBeLessThan(job.steps.indexOf(stepNamed(job, 'Build ')));
  });

  it("gives the job time for Expo's free queue (GitHub allows 360 minutes)", () => {
    expect(job['timeout-minutes']).toBe(360);
  });
});

describe('promptly-testflight.yml upload', () => {
  it('exports the three values the submit profile reads', () => {
    const { env } = stepNamed(load('testflight').jobs.testflight, 'Upload to');
    expect(env.EXPO_ASC_API_KEY_PATH).toBe('${{ runner.temp }}/asc_key.p8');
    expect(env.EXPO_ASC_KEY_ID).toBe('${{ secrets.ASC_KEY_ID }}');
    expect(env.EXPO_ASC_ISSUER_ID).toBe('${{ secrets.ASC_ISSUER_ID }}');
  });
});

describe('promptly-play.yml secrets check', () => {
  const step = stepNamed(load('play').jobs.play, 'Check secrets');
  const key = { type: 'service_account', private_key: 'k', client_email: 'robot' };
  const run = (env) => runStep(step.run, { ACTION: 'submit', EXPO_TOKEN: 't'.repeat(40), GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify(key), ...env });

  it('accepts a complete service account key', () => {
    expect(run({}).code).toBe(0);
  });

  it('fails, before the build, a key eas-cli would refuse (no client_email)', () => {
    const r = run({ GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ ...key, client_email: undefined }) });
    expect(r.code).toBe(1);
  });

  it('fails an Expo token with spaces or line breaks around it', () => {
    const r = run({ EXPO_TOKEN: `${'t'.repeat(40)}\n` });
    expect(r.code).toBe(1);
    expect(r.log).toContain('spaces or line breaks');
    expect(r.log).not.toContain('t'.repeat(40));
  });
});

describe('eas.json iOS build image', () => {
  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  const ci = fs.readFileSync(path.join(GITHUB, 'workflows', 'promptly-ci.yml'), 'utf8');

  // Without an image, SDK 58 builds with EAS's newest Xcode, which no CI job compiles with.
  it.each(['testflight', 'production'])('%s builds with the Xcode that CI uses', (profile) => {
    const xcode = /XCODE_VERSION: '([0-9.]+)'/.exec(ci)[1];
    expect(eas.build[profile].ios.image).toMatch(new RegExp(`^macos-[a-z]+-[0-9.]+-xcode-${xcode.replace('.', '\\.')}$`));
  });
});
