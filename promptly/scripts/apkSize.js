/**
 * B103: APK size report with a per-ABI budget (scripts/apk-budget.json).
 *   node scripts/apkSize.js <app.apk>
 *
 * The CI test APK holds two ABIs (arm64-v8a for phones, x86_64 for the emulator). Play delivers one
 * ABI per device, so besides the whole file this estimates the per-ABI size: everything outside
 * lib/ (code, resources, assets, signing) plus that ABI's lib/<abi>/ entries, as stored in the APK.
 * Reads the zip central directory only (no unzip, no dependency).
 *
 * Per measured value: PASS at or under budget, WARN (::warning::) above budget, FAIL (::error::,
 * exit 1) above budget + tolerance (10 %). A budget of null is not enforced yet: the value is
 * reported with a ::warning:: until a number measured on CI is written into apk-budget.json.
 * Raise a budget only on purpose, in the same commit as the growth, with the reason in `_note`.
 */
const fs = require('fs');
const path = require('path');

const EOCD = 0x06054b50;
const CDH = 0x02014b50;

/** Central-directory entries of a zip (an APK): name and stored (compressed) size. */
function zipEntries(buf) {
  // End of central directory: 22 bytes plus a comment of at most 65535 bytes, at the end.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip file (no end-of-central-directory record)');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('zip64 archives are not supported');
  if (cdOffset + cdSize > eocd) throw new Error('central directory runs past its end record');
  const entries = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== CDH) throw new Error(`bad central directory header at byte ${p}`);
    const compressed = buf.readUInt32LE(p + 20);
    const uncompressed = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.push({ name, compressed, uncompressed });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Whole-file size, lib/ bytes per ABI and the per-ABI estimate (common part + that ABI's libs). */
function apkSizes(entries, totalBytes) {
  const libs = {};
  for (const e of entries) {
    const m = /^lib\/([^/]+)\//.exec(e.name);
    if (m) libs[m[1]] = (libs[m[1]] ?? 0) + e.compressed;
  }
  const allLibs = Object.values(libs).reduce((a, b) => a + b, 0);
  const common = totalBytes - allLibs;
  const perAbi = {};
  for (const [abi, bytes] of Object.entries(libs)) perAbi[abi] = common + bytes;
  return { total: totalBytes, common, libs, perAbi };
}

const mb = (b) => `${(b / 1024 / 1024).toFixed(2)} MB`;

/** One row per budgeted or measured value, and whether the check fails. */
function checkBudget(sizes, budget) {
  const tol = typeof budget.tolerance === 'number' ? budget.tolerance : 0.1;
  const rows = [];
  const judge = (label, value, limit) => {
    if (value === undefined) {
      rows.push({ label, value: null, limit, status: 'FAIL', note: 'budgeted but not in the APK (ABI list changed: update apk-budget.json on purpose)' });
    } else if (limit === undefined) {
      rows.push({ label, value, limit: null, status: 'FAIL', note: 'in the APK but has no budget entry in apk-budget.json' });
    } else if (limit === null) {
      rows.push({ label, value, limit, status: 'NO BUDGET', note: 'reported only until a CI-measured budget is set' });
    } else if (value > limit * (1 + tol)) {
      rows.push({ label, value, limit, status: 'FAIL', note: `more than ${Math.round(tol * 100)} % over budget` });
    } else if (value > limit) {
      rows.push({ label, value, limit, status: 'WARN', note: `over budget, within the ${Math.round(tol * 100)} % tolerance` });
    } else {
      rows.push({ label, value, limit, status: 'PASS', note: '' });
    }
  };
  judge('whole APK', sizes.total, budget.totalBytes);
  const perAbiBudget = budget.perAbiBytes ?? {};
  const abis = [...new Set([...Object.keys(sizes.perAbi), ...Object.keys(perAbiBudget)])].sort();
  for (const abi of abis) judge(`per ABI: ${abi}`, sizes.perAbi[abi], perAbiBudget[abi]);
  return { rows, failed: rows.some((r) => r.status === 'FAIL') };
}

function formatRows(rows) {
  return rows.map((r) => {
    const value = r.value === null ? '-' : mb(r.value);
    const limit = r.limit === null ? 'not set' : `${mb(r.limit)}${r.value !== null ? ` (${((r.value / r.limit) * 100).toFixed(0)} %)` : ''}`;
    return { ...r, valueText: value, limitText: limit };
  });
}

function main(argv) {
  const apk = argv[0];
  if (!apk) {
    console.error('usage: apkSize.js <app.apk>');
    return 2;
  }
  const budget = JSON.parse(fs.readFileSync(path.join(__dirname, 'apk-budget.json'), 'utf8'));
  const buf = fs.readFileSync(apk);
  const sizes = apkSizes(zipEntries(buf), buf.length);
  const { rows, failed } = checkBudget(sizes, budget);
  const shown = formatRows(rows);
  console.log(`--- APK size: ${path.basename(apk)}`);
  console.log(`  outside lib/ (shared by every ABI): ${mb(sizes.common)}`);
  for (const [abi, bytes] of Object.entries(sizes.libs).sort()) console.log(`  lib/${abi}/: ${mb(bytes)}`);
  for (const r of shown) console.log(`${r.status.padEnd(9)} ${r.label}: ${r.valueText} (budget ${r.limitText})${r.note ? ` - ${r.note}` : ''}`);
  for (const r of shown) {
    if (r.status === 'FAIL') console.log(`::error::APK size, ${r.label}: ${r.valueText} (budget ${r.limitText}): ${r.note}`);
    else if (r.status === 'WARN' || r.status === 'NO BUDGET') console.log(`::warning::APK size, ${r.label}: ${r.valueText} (budget ${r.limitText}): ${r.note}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      `### APK size (${path.basename(apk)})`,
      '',
      '| Measure | Size | Budget | Result |',
      '|---|---|---|---|',
      ...shown.map((r) => `| ${r.label} | ${r.valueText} | ${r.limitText} | ${r.status}${r.note ? `: ${r.note}` : ''} |`),
      `| outside lib/ | ${mb(sizes.common)} | | |`,
      ...Object.entries(sizes.libs).sort().map(([abi, b]) => `| lib/${abi}/ | ${mb(b)} | | |`),
      '',
      'Per ABI = everything outside lib/ plus that ABI\'s libraries, as stored in this APK (what Play delivers to one device, roughly).',
      '',
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  }
  return failed ? 1 : 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { zipEntries, apkSizes, checkBudget };
