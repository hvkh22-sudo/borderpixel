/**
 * B109: skip-onboarding.yaml lets Home settle before a flow's first tap.
 *
 * ios-e2e on 172fe36 (run 50770603795, job 156679728118), gating flow 12-help: `tapOn home-settings`
 * COMPLETED 1 ms after `home-create` was seen, Settings never opened, and the scroll to
 * `settings-help` failed on plain Home. That is the "immediate" shape of every lost iOS tap in
 * docs/testing/ios-tap-unchanged-b109.md. The shared flow now waits (optionally, 5 s) for content that
 * only appears once Home's library load is in. These checks keep that wait real: optional (never a
 * new failure), short, after `home-create`, no retap, and every id in it is a testID Home renders.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..', '..');
const flowPath = path.join(root, '.maestro', 'shared', 'skip-onboarding.yaml');
const homePath = path.join(root, 'src', 'app', 'index.tsx');

const steps = () => {
  const docs = yaml.loadAll(fs.readFileSync(flowPath, 'utf8'));
  return docs[docs.length - 1];
};

const visibleId = (step) => step && step.extendedWaitUntil && step.extendedWaitUntil.visible && step.extendedWaitUntil.visible.id;

describe('skip-onboarding.yaml: Home settles before the first tap', () => {
  const list = steps();
  const homeCreate = list.findIndex((s) => visibleId(s) === 'home-create');
  const settle = list.findIndex((s, i) => i > homeCreate && typeof visibleId(s) === 'string' && visibleId(s).startsWith('('));

  it('waits for Home data after home-create, as the last step', () => {
    expect(homeCreate).toBeGreaterThanOrEqual(0);
    expect(settle).toBe(list.length - 1);
  });

  it('is optional and short, so it can only add time, never fail a flow', () => {
    const wait = list[settle].extendedWaitUntil;
    expect(wait.optional).toBe(true);
    expect(wait.timeout).toBeLessThanOrEqual(5000);
  });

  it('does not tap: no retap that could hide a lost tap', () => {
    expect(list.slice(homeCreate).some((s) => 'tapOn' in s)).toBe(false);
    expect(fs.readFileSync(flowPath, 'utf8')).not.toMatch(/retryTapIfNoChange/);
  });

  it('names only testIDs that Home renders after its load, not first-frame ones', () => {
    const ids = visibleId(list[settle]).replace(/^\(|\)$/g, '').split('|');
    const home = fs.readFileSync(homePath, 'utf8');
    expect(ids.length).toBeGreaterThanOrEqual(4);
    for (const id of ids) expect(home).toContain(`testID="${id}"`);
    // In the first frame (before the load) these exist, so waiting for them would settle nothing.
    for (const early of ['home-create', 'home-settings', 'home-takes', 'first-run-checklist']) expect(ids).not.toContain(early);
  });
});
