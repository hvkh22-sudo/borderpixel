/**
 * B53: the backup round-trip step in android-e2e-extra.sh.
 *
 * On run 49360909000 (job 151928162322) the step printed
 *   Package com.borderpixel.teleprompter with result: Backup is not allowed
 *   Package @pm@ with result: Success
 * and still went on to the restore check, because a bare `grep -i success` matched the @pm@ line.
 * The app was not allowed because the step force-stopped it first: Android skips packages in the
 * stopped state when it picks what to back up (BackupEligibilityRules), whatever allowBackup says.
 * The generated manifest has allowBackup=true (B121), so the check, not the app, was wrong.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '../../../.github/scripts/android-e2e-extra.sh');
const text = fs.readFileSync(SCRIPT, 'utf8');

function b53Block() {
  const start = text.indexOf('# --- B53:');
  const end = text.indexOf('# --- B54:');
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

/** The shell lines of the block that decide whether `bmgr backupnow` backed up the app. */
function successCheck(block) {
  const line = block.split('\n').find((l) => /backupnow\.txt"?;? *then/.test(l) && /grep/.test(l));
  expect(line).toBeDefined();
  return line;
}

const NOT_ALLOWED = [
  'Running incremental backup for 1 requested packages.',
  'Package com.borderpixel.teleprompter with result: Backup is not allowed',
  'Package @pm@ with result: Success',
  'Backup finished with result: Success',
  'Success',
].join('\n');

const BACKED_UP = [
  'Running incremental backup for 1 requested packages.',
  'Package com.borderpixel.teleprompter with result: Success',
  'Package @pm@ with result: Success',
  'Backup finished with result: Success',
].join('\n');

describe('B53 backup round-trip step', () => {
  it('does not force-stop the app before bmgr backupnow (stopped apps are skipped)', () => {
    const block = b53Block();
    const before = block.slice(0, block.indexOf('bmgr backupnow'));
    expect(before).not.toMatch(/am force-stop/);
  });

  it('judges the backup by the app\'s own result line, not any "Success"', () => {
    const block = b53Block();
    const line = successCheck(block);
    // Run the grep the script runs against the output seen on CI and a good one.
    const grep = line.match(/grep [^;]*?"\$OUT\/b53\/backupnow\.txt"/);
    expect(grep).not.toBeNull();
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'b53-'));
    fs.mkdirSync(path.join(dir, 'b53'));
    const run = (output) => {
      fs.writeFileSync(path.join(dir, 'b53', 'backupnow.txt'), output);
      try {
        execFileSync('sh', ['-c', `${grep[0]} >/dev/null`], {
          env: { ...process.env, OUT: dir, APP: 'com.borderpixel.teleprompter' },
        });
        return true;
      } catch {
        return false;
      }
    };
    expect(run(NOT_ALLOWED)).toBe(false);
    expect(run(BACKED_UP)).toBe(true);
  });
});
