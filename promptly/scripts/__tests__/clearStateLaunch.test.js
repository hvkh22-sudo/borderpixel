/**
 * Android clear-state launch (B53 on 7139824, flow 01 on e27a598): `launchApp clearState` cleared an app
 * still open from the previous flow and started it again about 1 s later, and Android's remove-task
 * timeout for the old task killed the starting process, leaving the system splash for the whole 90 s
 * wait. shared/launch.yaml now stops, clears and waits 3 s on Android before launching; iOS keeps the
 * single launchApp clearState. print-e2e-diagnostics.sh prints the end of maestro.log when a flow
 * stopped before its first command (B54 on 2bda024: the Maestro driver exited right after start).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const steps = () => yaml.loadAll(fs.readFileSync(path.join(REPO, 'promptly/.maestro/shared/launch.yaml'), 'utf8'))[1];
const CLEAR = "${typeof CLEAR_STATE !== 'undefined' && CLEAR_STATE === 'true'}";

describe('shared/launch.yaml with CLEAR_STATE', () => {
  it('on Android stops, clears and settles 3 s before a launch without clearState', () => {
    const block = steps().find((c) => c.runFlow?.when?.platform === 'Android' && c.runFlow.when.true === CLEAR);
    expect(block).toBeDefined();
    const cmds = block.runFlow.commands;
    expect(cmds[0]).toBe('stopApp');
    expect(cmds[1]).toBe('clearState');
    expect(cmds[2].extendedWaitUntil).toEqual({ visible: { id: 'e2e-clear-state-settle-never-present' }, timeout: 3000, optional: true });
    expect(cmds[3]).toEqual({ launchApp: { permissions: { all: 'allow' } } });
    expect(cmds).toHaveLength(4);
  });

  it('on iOS keeps the single launchApp clearState', () => {
    const block = steps().find((c) => c.runFlow?.when?.platform === 'iOS' && c.runFlow.when.true === CLEAR);
    expect(block.runFlow.commands).toEqual([{ launchApp: { clearState: true, permissions: { all: 'allow' } } }]);
  });

  it('runs exactly one launch per platform and case, and the 90 s wait still decides', () => {
    const launches = steps().filter((c) => JSON.stringify(c.runFlow?.commands ?? []).includes('launchApp'));
    expect(launches.map((c) => c.runFlow.when.platform ?? 'any')).toEqual(['Android', 'iOS', 'any']);
    const last = steps()[steps().length - 1];
    expect(last.extendedWaitUntil.timeout).toBe(90000);
    expect(last.extendedWaitUntil.optional).toBeUndefined();
  });
});

describe('print-e2e-diagnostics.sh', () => {
  const run = (files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-'));
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
    const r = spawnSync('sh', [path.join(REPO, '.github/scripts/print-e2e-diagnostics.sh'), dir], { encoding: 'utf8' });
    fs.rmSync(dir, { recursive: true, force: true });
    return r.stdout;
  };
  const log = Array.from({ length: 60 }, (_, i) => `log line ${i + 1}`).join('\n') + '\n';

  it('prints the last 40 lines of maestro.log when the flow left no commands file', () => {
    const out = run({ 'debug/maestro.log': log });
    expect(out).toMatch(/=== no commands file: last 40 lines of .*maestro\.log/);
    expect(out).toContain('log line 60');
    expect(out).toContain('log line 21');
    expect(out).not.toContain('log line 20\n');
  });

  it('does not print maestro.log when the flow ran commands', () => {
    const out = run({ 'debug/maestro.log': log, 'debug/commands-(flow).json': '[]' });
    expect(out).not.toContain('no commands file');
    expect(out).not.toContain('log line 60');
  });
});
