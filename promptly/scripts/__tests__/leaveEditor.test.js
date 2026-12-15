/**
 * Leaving the script editor in Maestro flows (android-e2e on 6196601, job 152250252248).
 *
 * Flow 12 pressed Back once after paste then undo, and the run stayed in the editor: the empty
 * editor keeps its body focused, so on Android the first Back may only close the keyboard (flow 02's
 * B100 step already allowed for that). Flow 02 then failed on the untitled script flow 12 left behind.
 * Every editor exit after the editor body had focus goes through shared/leave-editor.yaml, which
 * presses Back a second time only while the editor body is still on screen. It never presses a third
 * time, and the flows still wait for Home afterwards, so a Back that really fails still fails the flow.
 * hideKeyboard is not used: on Android it presses Back when no keyboard is up (02-script-crud.yaml).
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..', '..');
const flow = (name) => yaml.loadAll(fs.readFileSync(path.join(root, '.maestro', name), 'utf8'))[1];

describe('shared/leave-editor.yaml', () => {
  const steps = flow('shared/leave-editor.yaml');

  it('goes back once, then once more only while the editor body is still visible', () => {
    expect(steps[0]).toEqual({ runFlow: 'go-back.yaml' });
    const wait = steps[1].extendedWaitUntil;
    expect(wait.notVisible).toEqual({ id: 'editor-body' });
    expect(wait.optional).toBe(true);
    expect(wait.timeout).toBeLessThanOrEqual(3000);
    expect(steps[2].runFlow.when).toEqual({ visible: { id: 'editor-body' } });
    expect(steps[2].runFlow.commands).toEqual([{ runFlow: 'go-back.yaml' }]);
    expect(steps).toHaveLength(3);
  });

  it('does not use hideKeyboard', () => {
    expect(JSON.stringify(steps)).not.toContain('hideKeyboard');
  });
});

describe('flows that leave the editor after its body had focus', () => {
  const nextHomeWait = (steps, i) => steps.slice(i + 1).find((s) => s.extendedWaitUntil);

  it('flow 12 leaves the editor after paste then undo via leave-editor, then waits for Home', () => {
    const steps = flow('12-licenses-diagnostics.yaml');
    const undo = steps.findIndex((s) => s.tapOn && s.tapOn.id === 'editor-undo');
    const leave = steps.findIndex((s, i) => i > undo && s.runFlow === 'shared/leave-editor.yaml');
    expect(undo).toBeGreaterThan(-1);
    expect(leave).toBeGreaterThan(undo);
    expect(nextHomeWait(steps, leave).extendedWaitUntil.visible).toEqual({ id: 'home-create' });
    expect(steps.slice(undo, leave).some((s) => s.runFlow === 'shared/go-back.yaml')).toBe(false);
  });

  it('flow 02 uses leave-editor for undo-to-empty and for the blank-script exit', () => {
    const steps = flow('02-editor-undo-redo.yaml');
    const leaves = steps.map((s, i) => (s.runFlow === 'shared/leave-editor.yaml' ? i : -1)).filter((i) => i >= 0);
    expect(leaves).toHaveLength(2);
    for (const i of leaves) expect(nextHomeWait(steps, i).extendedWaitUntil.visible).toEqual({ id: 'home-create' });
    // The inline copy of the second Back is gone.
    expect(steps.some((s) => s.runFlow && s.runFlow.when && s.runFlow.when.visible && s.runFlow.when.visible.id === 'editor-body')).toBe(false);
  });
});
