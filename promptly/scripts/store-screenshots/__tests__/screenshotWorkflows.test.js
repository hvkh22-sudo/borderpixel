/**
 * The CI jobs that capture and frame store screenshots (B20, B21, B22, B24): structure checks over
 * the workflow files, so a later edit cannot quietly drop a set, a size or a count check.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const WORKFLOWS = path.resolve(__dirname, '..', '..', '..', '..', '.github', 'workflows');
const load = (name) => yaml.load(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
const runs = (job) => job.steps.map((s) => s.run ?? '').join('\n');

describe('promptly-store-screenshots.yml', () => {
  const wf = load('promptly-store-screenshots.yml');
  const shots = wf.jobs.screenshots;
  const frame = wf.jobs.frame;

  it('can still be started by hand from any branch', () => {
    // js-yaml reads the bare `on:` key as true.
    const on = wf.on ?? wf[true];
    expect(on).toHaveProperty('workflow_dispatch');
  });

  it('Pod install clones with the job token (the CocoaPods auth-prompt workaround from promptly-ci)', () => {
    const pod = shots.steps.find((s) => s.name === 'Pod install');
    expect(pod.env).toEqual({ GH_READ_TOKEN: '${{ github.token }}' });
    expect(pod.run).toMatch(/git config --global url\."https:\/\/x-access-token:\$\{GH_READ_TOKEN\}@github\.com\/"\.insteadOf "https:\/\/github\.com\/"/);
    expect(pod.run).toMatch(/\npod install/);
  });

  it('captures four sets: iPhone en and he, iPad en and he', () => {
    const r = runs(shots);
    for (const set of ['en', 'he', 'ipad-en', 'ipad-he']) expect(r).toMatch(new RegExp(`run_lang ${set} `));
  });

  it('fails when a raw set does not have exactly 5 files of an accepted Apple size', () => {
    const r = runs(shots);
    for (const [set, rule] of [['en', 'apple-iphone'], ['he', 'apple-iphone'], ['ipad-en', 'apple-ipad'], ['ipad-he', 'apple-ipad']]) {
      expect(r).toMatch(new RegExp(`check ${set} ${rule}\\b`));
    }
    expect(r).toMatch(/checkShots\.js --dir store --prefix "store-\$1-" --rule "\$2" --count 5/);
  });

  it('frames iPhone 6.9", 6.5", 6.1" and iPad 13" and checks every framed set (5 files, exact size)', () => {
    const r = runs(frame);
    expect(r).toMatch(/--sizes ios-6\.9 ios-6\.5 ios-6\.1 /);
    expect(r).toMatch(/--sizes ios-13 /);
    expect(r).toMatch(/for size in ios-6\.9 ios-6\.5 ios-6\.1 ios-13/);
    expect(r).toMatch(/checkShots\.js --dir "store-framed\/\$lang\/\$size" --rule "\$size" --count 5/);
  });
});

describe('promptly-ci.yml', () => {
  const wf = load('promptly-ci.yml');

  it('keeps the existing jobs', () => {
    for (const j of ['js', 'android', 'android-e2e', 'ios-build', 'ios-e2e']) expect(wf.jobs).toHaveProperty(j);
  });

  it('frame-play frames the Play captures after android-e2e and checks Play’s rules', () => {
    const job = wf.jobs['frame-play'];
    expect(job.needs).toBe('android-e2e');
    const r = runs(job);
    expect(r).toMatch(/--sizes play-phone/);
    expect(r).toMatch(/checkShots\.js --dir "\$raw" --rule play-raw --min 2 --expect 5/);
    expect(r).toMatch(/checkShots\.js --dir "play-framed\/\$lang\/play-phone" --rule play-phone --min 2 --expect 4/);
    expect(r).toMatch(/--rule play-feature --count 1/);
    const upload = job.steps.find((s) => (s.uses ?? '').startsWith('actions/upload-artifact@'));
    expect(upload.with.name).toBe('promptly-play-screenshots-framed');
  });

  it('frame-play does not frame the welcome shot: the CI APK has burn-in on, so its welcome copy promises captions in the video', () => {
    expect(runs(wf.jobs['frame-play'])).toMatch(/1-welcome\.png\) continue/);
  });
});
