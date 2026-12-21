/**
 * Flow 02 (editor undo / redo) makes each undo step one quick change.
 *
 * ios-e2e job 156749284895 (afe715c): `eraseText: 6` took 4.1 s on the iOS Simulator with pauses longer
 * than the editor's 1.2 s undo snapshot delay (UNDO_SNAPSHOT_MS), so the editor correctly snapshotted a
 * half-erased "Alpha beta gam", and Undo restored that instead of "Alpha beta gamma.". The flow now
 * appends a word with inputText and checks the body text exactly after Undo and Redo.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const flowPath = path.join(__dirname, '..', '..', '.maestro', '02-editor-undo-redo.yaml');
const docs = yaml.loadAll(fs.readFileSync(flowPath, 'utf8'));
const steps = docs[docs.length - 1];

describe('02-editor-undo-redo: one quick change per undo step', () => {
  it('does not erase before an undo (slow on iOS, splits into several snapshots)', () => {
    const firstUndo = steps.findIndex((s) => s.tapOn && s.tapOn.id === 'editor-undo');
    expect(firstUndo).toBeGreaterThan(0);
    expect(steps.slice(0, firstUndo).some((s) => 'eraseText' in s)).toBe(false);
  });

  it('checks the body text after the first Undo and after Redo, not only the word count', () => {
    const undo = steps.findIndex((s) => s.tapOn && s.tapOn.id === 'editor-undo');
    const redo = steps.findIndex((s) => s.tapOn && s.tapOn.id === 'editor-redo');
    const bodyCheck = (from, to) => steps.slice(from, to).find((s) => s.assertVisible && s.assertVisible.id === 'editor-body');
    const afterUndo = bodyCheck(undo, redo);
    const afterRedo = bodyCheck(redo, steps.length);
    expect(afterUndo.assertVisible.text).toMatch(/Alpha beta gamma/);
    expect(afterUndo.assertVisible.text).not.toMatch(/Delta/);
    expect(afterRedo.assertVisible.text).toMatch(/Delta/);
  });

  it('waits longer than the snapshot delay after each typed change', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'app', 'scripts', '[id].tsx'), 'utf8');
    const snapshotMs = Number(/UNDO_SNAPSHOT_MS = (\d+)/.exec(src)[1]);
    const typed = steps.map((s, i) => ('inputText' in s ? i : -1)).filter((i) => i >= 0 && i < steps.findIndex((s) => s.tapOn && s.tapOn.id === 'editor-undo'));
    expect(typed.length).toBeGreaterThanOrEqual(2);
    for (const i of typed) expect(steps[i + 1].extendedWaitUntil.timeout).toBeGreaterThan(snapshotMs);
  });
});
