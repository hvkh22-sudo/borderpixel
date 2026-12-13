/**
 * checkShots.js: the store-screenshot gate the screenshot jobs run (B22, B24). A set fails when a
 * file count is off or a size is not one the store accepts for that device class.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const { RULES, pngInfo, sizeProblems, setProblems, run } = require('../checkShots');

/** A PNG header (signature, IHDR, optional tRNS, empty IDAT, IEND): enough for pngInfo. */
function png(width, height, { colorType = 2, trns = false, pad = 0 } = {}) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'ascii'), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...(trns ? [chunk('tRNS', Buffer.alloc(6))] : []),
    chunk('IDAT', Buffer.alloc(pad)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function tmpDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checkshots-'));
  for (const [name, buf] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), buf);
  return dir;
}

const FRAME_PY = fs.readFileSync(path.join(__dirname, '..', 'frame.py'), 'utf8');
/** frame.py's SIZES dict as { key: [w, h] }. */
function frameSizes() {
  const block = /SIZES = \{([\s\S]*?)\n\}/.exec(FRAME_PY)[1];
  return Object.fromEntries([...block.matchAll(/"([\w.-]+)":\s*\((\d+),\s*(\d+)\)/g)].map((m) => [m[1], [Number(m[2]), Number(m[3])]]));
}

describe('pngInfo', () => {
  it('reads width, height and whether the image can carry transparency', () => {
    expect(pngInfo(png(1320, 2868))).toEqual({ width: 1320, height: 2868, alpha: false });
    expect(pngInfo(png(10, 20, { colorType: 6 }))).toMatchObject({ alpha: true });
    expect(pngInfo(png(10, 20, { colorType: 4 }))).toMatchObject({ alpha: true });
    expect(pngInfo(png(10, 20, { colorType: 2, trns: true }))).toMatchObject({ alpha: true });
  });

  it('rejects a file that is not a PNG', () => {
    expect(() => pngInfo(Buffer.from('not a png at all, just text'))).toThrow(/not a PNG/);
  });
});

describe('framed sizes match frame.py and Apple', () => {
  it('frame.py has the 13-inch iPad size Apple lists (2064 x 2752)', () => {
    expect(frameSizes()['ios-13']).toEqual([2064, 2752]);
  });

  it('every frame.py size has an exact-size rule with the same pixels', () => {
    for (const [key, wh] of Object.entries(frameSizes())) expect(RULES[key]?.sizes).toEqual([wh]);
  });

  it('every framed Apple size is on Apple’s accepted list for its device class', () => {
    for (const key of ['ios-6.9', 'ios-6.5', 'ios-6.1']) expect(RULES['apple-iphone'].sizes).toContainEqual(RULES[key].sizes[0]);
    expect(RULES['apple-ipad'].sizes).toContainEqual(RULES['ios-13'].sizes[0]);
  });
});

describe('sizeProblems', () => {
  it('accepts the iPhone and iPad simulator capture sizes and rejects others', () => {
    expect(sizeProblems({ width: 1320, height: 2868, alpha: true, bytes: 1 }, RULES['apple-iphone'])).toEqual([]);
    expect(sizeProblems({ width: 2064, height: 2752, alpha: true, bytes: 1 }, RULES['apple-ipad'])).toEqual([]);
    expect(sizeProblems({ width: 1320, height: 2868, alpha: false, bytes: 1 }, RULES['apple-ipad'])[0]).toMatch(/1320x2868 is not an accepted size/);
    expect(sizeProblems({ width: 1170, height: 2532, alpha: false, bytes: 1 }, RULES['apple-iphone'])).toHaveLength(1);
  });

  it('framed store images must have no alpha channel', () => {
    expect(sizeProblems({ width: 1320, height: 2868, alpha: true, bytes: 1 }, RULES['ios-6.9'])[0]).toMatch(/alpha/);
    expect(sizeProblems({ width: 1080, height: 1920, alpha: true, bytes: 1 }, RULES['play-phone'])[0]).toMatch(/alpha/);
  });

  it('Play: each side 320 to 3840 px and the long side at most twice the short side', () => {
    const play = RULES['play-raw'];
    expect(sizeProblems({ width: 1080, height: 2160, alpha: true, bytes: 1 }, play)).toEqual([]);
    expect(sizeProblems({ width: 1080, height: 2400, alpha: true, bytes: 1 }, play)[0]).toMatch(/2:1/);
    expect(sizeProblems({ width: 300, height: 500, alpha: true, bytes: 1 }, play)[0]).toMatch(/320/);
    expect(sizeProblems({ width: 2000, height: 3900, alpha: true, bytes: 1 }, play)[0]).toMatch(/3840/);
  });

  it('Play: a framed screenshot over 8 MB fails', () => {
    expect(sizeProblems({ width: 1080, height: 1920, alpha: false, bytes: 9 * 1024 * 1024 }, RULES['play-phone'])[0]).toMatch(/8 MB/);
  });
});

describe('setProblems (counts)', () => {
  const ok = { width: 1320, height: 2868, alpha: false, bytes: 1 };
  const files = (n) => Array.from({ length: n }, (_, i) => ({ name: `0${i + 1}.png`, ...ok }));

  it('--count is exact: 4 of 5 is an error', () => {
    expect(setProblems(files(5), RULES['ios-6.9'], { count: 5 }).errors).toEqual([]);
    expect(setProblems(files(4), RULES['ios-6.9'], { count: 5 }).errors[0]).toMatch(/4 file\(s\), expected 5/);
  });

  it('--min is an error, --expect only a warning', () => {
    const r = setProblems(files(3), RULES['ios-6.9'], { min: 2, expect: 5 });
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/3 file\(s\), expected 5/);
    expect(setProblems(files(1), RULES['ios-6.9'], { min: 2, expect: 5 }).errors[0]).toMatch(/at least 2/);
  });

  it('more files than the store takes is an error (Apple 10, Play 8)', () => {
    expect(setProblems(files(11), RULES['ios-6.9'], {}).errors[0]).toMatch(/at most 10/);
    const play = Array.from({ length: 9 }, (_, i) => ({ name: `${i}.png`, width: 1080, height: 1920, alpha: false, bytes: 1 }));
    expect(setProblems(play, RULES['play-phone'], {}).errors[0]).toMatch(/at most 8/);
  });
});

describe('run (CLI)', () => {
  it('passes a complete raw iPhone set and ignores other sets and previews', () => {
    const dir = tmpDir({
      ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`store-en-${i}-x.png`, png(1320, 2868, { colorType: 6 })])),
      'store-ipad-en-1-x.png': png(2064, 2752),
      'store-en-1-x.preview.jpg': Buffer.from('jpeg'),
    });
    const r = run(['--dir', dir, '--prefix', 'store-en-', '--rule', 'apple-iphone', '--count', '5', '--label', 'en']);
    expect(r.code).toBe(0);
    expect(r.lines.join('\n')).toMatch(/en: 5 file\(s\) OK/);
  });

  it('fails with ::error:: when a set is short or a size is wrong', () => {
    const dir = tmpDir({
      'store-ipad-he-1-x.png': png(2064, 2752),
      'store-ipad-he-2-x.png': png(1320, 2868),
    });
    const r = run(['--dir', dir, '--prefix', 'store-ipad-he-', '--rule', 'apple-ipad', '--count', '5', '--label', 'ipad-he']);
    expect(r.code).toBe(1);
    const out = r.lines.join('\n');
    expect(out).toMatch(/::error::ipad-he: 2 file\(s\), expected 5/);
    expect(out).toMatch(/::error::ipad-he: store-ipad-he-2-x.png: 1320x2868 is not an accepted size/);
  });

  it('a missing folder is an error, not a pass', () => {
    const r = run(['--dir', path.join(os.tmpdir(), 'checkshots-does-not-exist'), '--rule', 'ios-13', '--count', '5']);
    expect(r.code).toBe(1);
    expect(r.lines.join('\n')).toMatch(/::error::.*0 file\(s\), expected 5/);
  });

  it('an unknown rule is a usage error', () => {
    expect(run(['--dir', '.', '--rule', 'nope']).code).toBe(2);
  });
});
