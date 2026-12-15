/**
 * B66: when a native build fails, the full Gradle / xcodebuild log is kept as a 7-day artifact
 * (the build steps print only the error lines). Pins both upload steps to `if: failure()` and to the
 * log files the build steps write.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const wf = yaml.load(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8'));

describe('native build logs on failure (B66)', () => {
  it.each([
    ['android', 'gradle.log', 'promptly-android-build-log', 'promptly/android/gradle.log'],
    ['ios-build', 'build.log', 'promptly-ios-build-log', 'promptly/ios/build.log'],
  ])('%s writes %s and uploads it only when the job failed', (job, log, name, file) => {
    const steps = wf.jobs[job].steps;
    const build = steps.findIndex((s) => typeof s.run === 'string' && s.run.includes(`> ${log} 2>&1`));
    expect(build).toBeGreaterThan(-1);
    const upload = steps.findIndex((s) => s.with && s.with.name === name);
    expect(upload).toBeGreaterThan(build);
    const s = steps[upload];
    expect(s.if).toBe('failure()');
    expect(s.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/);
    expect(String(s.with.path).split('\n').map((l) => l.trim())).toContain(file);
    expect(s.with['retention-days']).toBe(7);
  });
});
