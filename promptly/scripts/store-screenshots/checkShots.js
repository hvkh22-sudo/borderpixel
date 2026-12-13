#!/usr/bin/env node
/**
 * Store-screenshot gate for CI: counts the PNGs of one set and checks each one's pixel size against
 * what the store accepts for that device class. Prints ::error:: / ::warning:: lines (GitHub Actions
 * annotations) and exits 1 on an error. No dependencies (reads the PNG header itself).
 *
 *   node scripts/store-screenshots/checkShots.js --dir DIR [--prefix store-en-] --rule RULE
 *        [--count N | --min N --expect N] [--label NAME]
 *
 * --count N   exactly N files, else an error.
 * --min N     fewer than N files is an error;  --expect N  a count other than N is a warning.
 * A rule's store maximum (Apple 10, Play 8 per device type) is always an error when exceeded.
 *
 * Rules:
 *   apple-iphone  raw iPhone captures: any size Apple lists for 6.9", 6.5" or 6.3"/6.1" iPhones.
 *   apple-ipad    raw iPad captures: Apple's 13" iPad sizes.
 *   ios-6.9 ios-6.5 ios-6.1 ios-13 play-phone  framed output: exactly frame.py's size, no alpha.
 *   play-raw      raw Play captures: each side 320–3840 px, long side at most 2x the short side.
 *   play-feature  the Play feature graphic: 1024 x 500, no alpha.
 *
 * Apple sizes: App Store Connect help, "Screenshot specifications" (re-read 2026-12-13): 6.9"
 * 1260x2736, 1290x2796, 1320x2868; 6.5" 1284x2778, 1242x2688; 6.3"/6.1" (Dynamic Island, medium)
 * 1179x2556, 1206x2622; 13" iPad 2064x2752, 2048x2732; up to 10 per size; no alpha channel.
 * Play limits: Google's help page was not reachable from the authoring environment; these are the
 * limits in scripts/store-screenshots/README.md (320–3840 px per side, at most 2:1, 2 to 8 per
 * device type, 8 MB per file). Re-check them in Play Console when uploading.
 */
const fs = require('fs');
const path = require('path');

const MB = 1024 * 1024;
const APPLE_IPHONE = [
  [1320, 2868],
  [1290, 2796],
  [1260, 2736],
  [1284, 2778],
  [1242, 2688],
  [1206, 2622],
  [1179, 2556],
];
const APPLE_IPAD = [
  [2064, 2752],
  [2048, 2732],
];
const PLAY_LIMITS = { play: true, max: 8, maxBytes: 8 * MB };

/** sizes: accepted [w, h] (portrait); noAlpha: framed output; play: Play's side/ratio limits. */
const RULES = {
  'apple-iphone': { sizes: APPLE_IPHONE, max: 10 },
  'apple-ipad': { sizes: APPLE_IPAD, max: 10 },
  // Framed output (frame.py SIZES; a test keeps the two in step).
  'ios-6.9': { sizes: [[1320, 2868]], noAlpha: true, max: 10 },
  'ios-6.5': { sizes: [[1284, 2778]], noAlpha: true, max: 10 },
  'ios-6.1': { sizes: [[1206, 2622]], noAlpha: true, max: 10 },
  'ios-13': { sizes: [[2064, 2752]], noAlpha: true, max: 10 },
  'play-phone': { sizes: [[1080, 1920]], noAlpha: true, ...PLAY_LIMITS },
  'play-raw': { ...PLAY_LIMITS },
  'play-feature': { sizes: [[1024, 500]], noAlpha: true, max: 1 },
};

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width, height and whether the PNG can carry transparency (alpha colour type or a tRNS chunk). */
function pngInfo(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIGNATURE) || buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('not a PNG');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf[25];
  let alpha = colorType === 4 || colorType === 6;
  // tRNS, when present, comes before the first IDAT.
  for (let off = 8; off + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'tRNS') alpha = true;
    if (type === 'IDAT' || type === 'IEND') break;
    off += 12 + len;
  }
  return { width, height, alpha };
}

/** Problems with one image ({ width, height, alpha, bytes }) under a rule. */
function sizeProblems(img, rule) {
  const out = [];
  const { width: w, height: h } = img;
  if (rule.sizes && !rule.sizes.some(([sw, sh]) => sw === w && sh === h)) {
    out.push(`${w}x${h} is not an accepted size (${rule.sizes.map(([sw, sh]) => `${sw}x${sh}`).join(', ')})`);
  }
  if (rule.play) {
    const short = Math.min(w, h);
    const long = Math.max(w, h);
    if (short < 320) out.push(`${w}x${h}: Play needs at least 320 px per side`);
    if (long > 3840) out.push(`${w}x${h}: Play allows at most 3840 px per side`);
    if (long > 2 * short) out.push(`${w}x${h}: Play allows at most 2:1 (long side ${long} > 2 x ${short})`);
  }
  if (rule.maxBytes && img.bytes > rule.maxBytes) out.push(`${(img.bytes / MB).toFixed(1)} MB is over the ${rule.maxBytes / MB} MB limit`);
  if (rule.noAlpha && img.alpha) out.push(`${w}x${h} has an alpha channel (stores reject transparency)`);
  return out;
}

/** Errors and warnings for a set of images ({ name, width, height, alpha, bytes }). */
function setProblems(files, rule, { count, min, expect } = {}) {
  const errors = [];
  const warnings = [];
  const n = files.length;
  if (count !== undefined && n !== count) errors.push(`${n} file(s), expected ${count}`);
  if (min !== undefined && n < min) errors.push(`${n} file(s), the store needs at least ${min}`);
  else if (expect !== undefined && n !== expect) warnings.push(`${n} file(s), expected ${expect}`);
  if (rule.max !== undefined && n > rule.max) errors.push(`${n} file(s), the store takes at most ${rule.max}`);
  for (const f of files) for (const p of sizeProblems(f, rule)) errors.push(`${f.name}: ${p}`);
  return { errors, warnings };
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i].replace(/^--/, '');
    opts[key] = argv[i + 1];
    i += 1;
  }
  return opts;
}

/** CLI body: returns { code, lines } (0 ok, 1 check failed, 2 usage error). */
function run(argv) {
  const o = parseArgs(argv);
  const rule = RULES[o.rule];
  if (!o.dir || !rule) {
    return { code: 2, lines: [`usage: checkShots.js --dir DIR --rule (${Object.keys(RULES).join('|')}) [--prefix P] [--count N | --min N --expect N]`] };
  }
  const num = (v) => (v === undefined ? undefined : Number(v));
  const prefix = o.prefix ?? '';
  const label = o.label ?? path.join(o.dir, `${prefix}*.png`);
  const names = fs.existsSync(o.dir) ? fs.readdirSync(o.dir).filter((f) => f.startsWith(prefix) && f.endsWith('.png')).sort() : [];
  const files = [];
  const errors = [];
  for (const name of names) {
    const buf = fs.readFileSync(path.join(o.dir, name));
    try {
      files.push({ name, bytes: buf.length, ...pngInfo(buf) });
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
    }
  }
  const r = setProblems(files, rule, { count: num(o.count), min: num(o.min), expect: num(o.expect) });
  errors.push(...r.errors);
  const lines = [
    ...files.map((f) => `${label}: ${f.name} ${f.width}x${f.height}${f.alpha ? ' (alpha)' : ''}`),
    ...r.warnings.map((w) => `::warning::${label}: ${w}`),
    ...errors.map((e) => `::error::${label}: ${e}`),
  ];
  if (!errors.length) lines.push(`${label}: ${files.length} file(s) OK (${o.rule})`);
  return { code: errors.length ? 1 : 0, lines };
}

module.exports = { RULES, pngInfo, sizeProblems, setProblems, run };

if (require.main === module) {
  const { code, lines } = run(process.argv.slice(2));
  for (const l of lines) console.log(l);
  process.exit(code);
}
