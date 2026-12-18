/**
 * B103: APK size report and per-ABI budget (scripts/apkSize.js, scripts/apk-budget.json).
 * The zips are built here (stored entries, no compression), so the sizes are exact.
 */
const fs = require('fs');
const path = require('path');

const { zipEntries, apkSizes, checkBudget } = require('../apkSize');

/** A minimal zip: local headers + data, central directory, end record (optional trailing comment). */
function makeZip(files, comment = '') {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, size] of files) {
    const n = Buffer.from(name, 'utf8');
    const data = Buffer.alloc(size, 7);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt32LE(size, 18);
    lh.writeUInt32LE(size, 22);
    lh.writeUInt16LE(n.length, 26);
    locals.push(lh, n, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt32LE(size, 20);
    ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, n);
    offset += 30 + n.length + size;
  }
  const cd = Buffer.concat(central);
  const c = Buffer.from(comment, 'utf8');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(c.length, 20);
  return Buffer.concat([...locals, cd, end, c]);
}

const FILES = [
  ['AndroidManifest.xml', 1000],
  ['classes.dex', 5000],
  ['assets/index.android.bundle', 7000],
  ['lib/arm64-v8a/libreactnative.so', 3000],
  ['lib/arm64-v8a/libhermes.so', 1000],
  ['lib/x86_64/libreactnative.so', 3500],
  ['lib/x86_64/libhermes.so', 1200],
];

describe('APK size (B103)', () => {
  it('reads every central-directory entry, also with a trailing zip comment', () => {
    for (const comment of ['', 'signed-by-test']) {
      const entries = zipEntries(makeZip(FILES, comment));
      expect(entries.map((e) => [e.name, e.compressed])).toEqual(FILES);
    }
    expect(() => zipEntries(Buffer.from('not a zip at all, just some bytes'))).toThrow(/not a zip/);
  });

  it('splits lib/ by ABI; per-ABI = everything outside lib/ plus that ABI', () => {
    const buf = makeZip(FILES);
    const s = apkSizes(zipEntries(buf), buf.length);
    expect(s.total).toBe(buf.length);
    expect(s.libs).toEqual({ 'arm64-v8a': 4000, x86_64: 4700 });
    expect(s.common).toBe(buf.length - 8700);
    expect(s.perAbi).toEqual({ 'arm64-v8a': buf.length - 4700, x86_64: buf.length - 4000 });
  });

  const sizes = { total: 1000, common: 600, libs: { a: 400 }, perAbi: { a: 900 } };
  const status = (budget) => checkBudget(sizes, budget).rows.map((r) => `${r.label}=${r.status}`);

  it('passes at budget, warns above it, fails above budget + 10 %', () => {
    expect(status({ totalBytes: 1000, perAbiBytes: { a: 900 } })).toEqual(['whole APK=PASS', 'per ABI: a=PASS']);
    expect(status({ totalBytes: 950, perAbiBytes: { a: 900 } })).toEqual(['whole APK=WARN', 'per ABI: a=PASS']);
    const over = checkBudget(sizes, { totalBytes: 1000, perAbiBytes: { a: 800 } });
    expect(over.rows.map((r) => r.status)).toEqual(['PASS', 'FAIL']);
    expect(over.failed).toBe(true);
    expect(checkBudget(sizes, { totalBytes: 950, perAbiBytes: { a: 900 } }).failed).toBe(false);
  });

  it('a null budget is reported, not enforced; a missing or extra ABI fails', () => {
    const open = checkBudget(sizes, { totalBytes: null, perAbiBytes: { a: null } });
    expect(open.rows.map((r) => r.status)).toEqual(['NO BUDGET', 'NO BUDGET']);
    expect(open.failed).toBe(false);
    expect(status({ totalBytes: 1000, perAbiBytes: {} })).toEqual(['whole APK=PASS', 'per ABI: a=FAIL']);
    expect(status({ totalBytes: 1000, perAbiBytes: { a: 900, b: 900 } })).toEqual(['whole APK=PASS', 'per ABI: a=PASS', 'per ABI: b=FAIL']);
  });

  it('apk-budget.json budgets exactly the ABIs the CI test APK is built with', () => {
    const budget = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apk-budget.json'), 'utf8'));
    const wf = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8');
    const abis = /-PreactNativeArchitectures=([\w,-]+)/.exec(wf)[1].split(',').sort();
    expect(Object.keys(budget.perAbiBytes).sort()).toEqual(abis);
    expect(budget.tolerance).toBe(0.1);
    for (const v of [budget.totalBytes, ...Object.values(budget.perAbiBytes)]) expect(v === null || (Number.isInteger(v) && v > 0)).toBe(true);
    // The android job runs the check on the built APK.
    expect(wf).toMatch(/for f in android\/app\/build\/outputs\/apk\/release\/\*\.apk; do node scripts\/apkSize\.js "\$f"/);
  });

  // Set on 2026-12-14 from CI (android job 151401599793: 79.85 / 46.98 / 47.54 MB). Changed on purpose:
  // until then the budgets were null and the step had continue-on-error (report only).
  describe('budgets set from the CI measurement, gating', () => {
    const MB = 1024 * 1024;
    const budget = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apk-budget.json'), 'utf8'));
    const limits = { whole: budget.totalBytes, ...budget.perAbiBytes };

    it('every budget is set and about 8 % (5-10 %) above the measured size', () => {
      expect(Object.keys(budget.measuredMB).sort()).toEqual(Object.keys(limits).sort());
      for (const [k, mbValue] of Object.entries(budget.measuredMB)) {
        expect(Number.isInteger(limits[k])).toBe(true);
        const ratio = limits[k] / (mbValue * MB);
        expect(ratio).toBeGreaterThanOrEqual(1.05);
        expect(ratio).toBeLessThanOrEqual(1.1);
      }
      expect(budget.measuredMB).toEqual({ whole: 79.85, 'arm64-v8a': 46.98, x86_64: 47.54 });
    });

    it('the measured APK passes; an APK 20 % larger fails the check', () => {
      const m = budget.measuredMB;
      const at = (f) => ({
        total: Math.round(m.whole * MB * f),
        perAbi: { 'arm64-v8a': Math.round(m['arm64-v8a'] * MB * f), x86_64: Math.round(m.x86_64 * MB * f) },
      });
      const ok = checkBudget(at(1), budget);
      expect(ok.rows.map((r) => r.status)).toEqual(['PASS', 'PASS', 'PASS']);
      expect(ok.failed).toBe(false);
      // +12 %: over budget, within the tolerance (warnings only).
      expect(checkBudget(at(1.12), budget).rows.map((r) => r.status)).toEqual(['WARN', 'WARN', 'WARN']);
      expect(checkBudget(at(1.12), budget).failed).toBe(false);
      const big = checkBudget(at(1.2), budget);
      expect(big.rows.map((r) => r.status)).toEqual(['FAIL', 'FAIL', 'FAIL']);
      expect(big.failed).toBe(true);
    });

    it('the APK size step gates the android job (no continue-on-error)', () => {
      const yaml = require('js-yaml');
      const wf = yaml.load(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8'));
      const steps = wf.jobs.android.steps;
      const step = steps.find((s) => s.name === 'APK size (B103)');
      expect(step).toBeDefined();
      expect(step).not.toHaveProperty('continue-on-error');
      // Its only condition: the build passed. It also runs when the gating B121 step before it failed.
      expect(step.if).toBe("${{ !cancelled() && steps.assemble.outcome == 'success' }}");
      expect(wf.jobs.android).not.toHaveProperty('continue-on-error');
      expect(step.run).toMatch(/\|\| rc=1/);
      expect(step.run).toMatch(/exit \$rc/);
    });
  });
});
