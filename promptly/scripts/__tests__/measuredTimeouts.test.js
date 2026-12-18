/**
 * N8 (2026-12-18): measured headroom for two gating waits that ran close to their limits.
 * - 02-script-crud (both platforms, gating in the core runs): the wait for the blank editor's body after
 *   `create-blank` took 9.4 s of its 10 s (NEAR-TIMEOUT, ios-e2e job 153153788192). Now 20 s.
 * - 13-take-retake-delete (Android part, gating in new-flows): the scrolls down to Retake and Delete
 *   below the take's video took up to 15.0 s of Maestro's default 20 s (NEAR-TIMEOUT, android-e2e job
 *   153108952395). Now an explicit 30 s each (safeZoneScroll.test.js lists them among the scrolls allowed
 *   above 20 s).
 * About 2x the slowest measured pass, as for the safe-zone scroll. No retry or optional step is added,
 * so a step that really hangs still fails.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const maestroDir = path.join(__dirname, '..', '..', '.maestro');
const text = (file) => fs.readFileSync(path.join(maestroDir, file), 'utf8');
const steps = (file) => yaml.loadAll(text(file))[1] || [];

/** Every step, nested runFlow commands included, in order. */
function flat(list) {
  const out = [];
  const walk = (items) => {
    for (const s of items || []) {
      out.push(s);
      if (s && s.runFlow && s.runFlow.commands) walk(s.runFlow.commands);
    }
  };
  walk(list);
  return out;
}

describe('02-script-crud: wait for the editor body (N8)', () => {
  const all = flat(steps('02-script-crud.yaml'));
  const tap = all.findIndex((s) => s && s.tapOn && s.tapOn.id === 'create-blank');

  it('waits 20 s for editor-body right after create-blank (measured 9.4 s of 10 s)', () => {
    expect(tap).toBeGreaterThan(-1);
    const wait = all[tap + 1].extendedWaitUntil;
    expect(wait.visible.id).toBe('editor-body');
    expect(wait.timeout).toBe(20000);
    expect(wait.optional).toBeUndefined();
  });

  it('changes no other wait in the flow', () => {
    const others = all
      .filter((s) => s && s.extendedWaitUntil)
      .map((s) => s.extendedWaitUntil)
      .filter((w) => w.timeout > 10000);
    expect(others.map((w) => (w.visible || w.notVisible).id)).toEqual(['editor-body']);
  });
});

describe('13-take-retake-delete: scrolls to Retake and Delete (N8)', () => {
  const android = flat(steps('13-take-retake-delete.yaml'));
  const scrollTo = (id) => android.filter((s) => s && s.scrollUntilVisible && s.scrollUntilVisible.element.id === id).map((s) => s.scrollUntilVisible);

  it('gives each an explicit 30 s (measured 15.0 s of the default 20 s), not optional', () => {
    for (const id of ['take-retake', 'take-delete']) {
      const found = scrollTo(id);
      expect(found).toHaveLength(1);
      expect(found[0].timeout).toBe(30000);
      expect(found[0].direction).toBe('DOWN');
      expect(found[0].centerElement).toBe(true);
      expect(found[0].optional).toBeUndefined();
    }
  });

  it('adds no retry to either flow', () => {
    for (const f of ['02-script-crud.yaml', '13-take-retake-delete.yaml']) {
      expect(flat(steps(f)).some((s) => s && s.retry)).toBe(false);
    }
  });
});
