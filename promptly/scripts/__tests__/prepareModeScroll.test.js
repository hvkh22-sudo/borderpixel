/**
 * Scrolls to the Prepare mode buttons (mode-manual / mode-timed / mode-voice) must center them.
 *
 * Prepare's "Open camera" footer sits below the ScrollView, and the mode row starts just under the
 * fold when the first-visit setup tip is shown. On the iOS Simulator, XCTest reports the clipped row
 * with its frame inside the screen bounds, so a plain scrollUntilVisible counts it as visible and
 * does not swipe: ios-e2e job 156590586334 (d0322ff), flow 13-take-retake-delete. The scroll ended in
 * 1.8 s, the tap on mode-voice landed under the footer, and the failure screenshot shows Prepare still
 * scrolled to the top with no mode on screen ("Assertion is false: id: mode-voice, selected is
 * visible"). centerElement keeps swiping until the row is near the middle of the screen, where it is
 * on screen on both platforms.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const maestroDir = path.join(__dirname, '..', '..', '.maestro');

const flowFiles = () => {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.name.endsWith('.yaml')) out.push(r);
    }
  };
  walk(maestroDir, '');
  return out;
};

const scrolls = (file) => {
  const docs = yaml.loadAll(fs.readFileSync(path.join(maestroDir, file), 'utf8'));
  const out = [];
  const walk = (items) => {
    if (!Array.isArray(items)) return;
    for (const s of items) {
      if (!s || typeof s !== 'object') continue;
      if (s.scrollUntilVisible) out.push(s.scrollUntilVisible);
      if (s.runFlow && s.runFlow.commands) walk(s.runFlow.commands);
      if (s.repeat && s.repeat.commands) walk(s.repeat.commands);
      if (s.retry && s.retry.commands) walk(s.retry.commands);
    }
  };
  for (const d of docs) walk(d);
  return out;
};

describe('scrolls to the Prepare mode buttons', () => {
  const modeScrolls = flowFiles().flatMap((f) =>
    scrolls(f)
      .filter((s) => s.element && typeof s.element.id === 'string' && /^mode-/.test(s.element.id))
      .map((s) => ({ file: f, s })),
  );

  it('exist (flow 13-take-retake-delete and the shared timed take scroll to them)', () => {
    const files = modeScrolls.map((m) => m.file);
    expect(files).toEqual(expect.arrayContaining(['13-take-retake-delete.yaml', 'shared/record-timed-take.yaml']));
  });

  // 11-store only checks that Voice Follow is offered (after its screenshot, nothing is tapped), inside
  // a 10 s budget; centering would add swipes to that budget for no tap. It is the one exception.
  const PRESENCE_ONLY = ['11-store.yaml:mode-voice'];

  it('all center the row, so it is not left clipped under the Open camera footer (iOS)', () => {
    const notCentered = modeScrolls
      .map((m) => ({ ...m, key: `${m.file}:${m.s.element.id}` }))
      .filter((m) => m.s.centerElement !== true && !PRESENCE_ONLY.includes(m.key))
      .map((m) => m.key);
    expect(notCentered).toEqual([]);
  });

  it('keep the presence-only exception real (11-store scrolls to mode-voice and taps nothing there)', () => {
    expect(modeScrolls.map((m) => `${m.file}:${m.s.element.id}`)).toEqual(expect.arrayContaining(PRESENCE_ONLY));
  });
});
