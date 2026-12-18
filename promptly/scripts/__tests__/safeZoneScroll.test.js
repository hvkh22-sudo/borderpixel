/**
 * Flow 19's scroll to the safe-zone switch (safe-zone-en gating failures on e4bd194 and 7abfb59,
 * job 152191700243).
 *
 * The switch sits about six swipes down the Prepare screen, and Maestro swipes, then waits for the
 * screen to settle, about 3 s per swipe on the CI emulator. Measured on that step: 19.8 s (pass, he)
 * and 22.2 s (fail, en) in job 152191700243; 16.1 s and 15.4 s in job 152250252248. Every other
 * scrollUntilVisible in those jobs took 0.1-5.5 s. The failure screenshot shows the switch fully on
 * screen after the last swipe: the step ran out of its default 20 s, the app did not hang. So this
 * one step gets its own measured budget, like the earlier one in shared/record-timed-take.yaml.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const maestroDir = path.join(__dirname, '..', '..', '.maestro');
const steps = (file) => yaml.loadAll(fs.readFileSync(path.join(maestroDir, file), 'utf8'))[1] || [];

const scrolls = (list) => {
  const out = [];
  const walk = (items) => {
    for (const s of items || []) {
      if (s && s.scrollUntilVisible) out.push(s.scrollUntilVisible);
      if (s && s.runFlow && s.runFlow.commands) walk(s.runFlow.commands);
      if (s && s.repeat && s.repeat.commands) walk(s.repeat.commands);
    }
  };
  walk(list);
  return out;
};

describe('flow 19 scroll to the safe-zone switch', () => {
  it('has a 40 s budget (about twice the slowest measured pass)', () => {
    const s = scrolls(steps('19-safe-zone.yaml')).find((x) => x.element.id === 'prepare-safe-zone');
    expect(s).toBeDefined();
    expect(s.timeout).toBe(40000);
    expect(s.direction).toBe('DOWN');
  });

  it('joins the earlier measured exceptions; no other scroll goes above Maestro\'s 20 s default', () => {
    const files = [
      ...fs.readdirSync(maestroDir).filter((f) => f.endsWith('.yaml')),
      ...fs.readdirSync(path.join(maestroDir, 'shared')).filter((f) => f.endsWith('.yaml')).map((f) => `shared/${f}`),
    ];
    const over = [];
    for (const f of files) {
      for (const s of scrolls(steps(f))) if (Number(s.timeout) > 20000) over.push(`${f}:${s.element.id || s.element.text}`);
    }
    // record-timed-take: 30 s, measured 7.9-9.0 s against an earlier 10 s limit (see its comment).
    // 13-take-retake-delete (N8, Android only): the two scrolls to Retake and Delete below the take's
    // video, 30 s, measured up to 15.0 s of the default 20 s (android-e2e job 153108952395). Only these
    // two steps of flow 13; its other scrolls keep the default (timings: measuredTimeouts.test.js).
    expect(over.sort()).toEqual([
      '13-take-retake-delete.yaml:take-delete',
      '13-take-retake-delete.yaml:take-retake',
      '19-safe-zone.yaml:prepare-safe-zone',
      'shared/record-timed-take.yaml:Countdown',
    ]);
  });
});
