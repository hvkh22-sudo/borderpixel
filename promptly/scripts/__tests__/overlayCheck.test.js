/**
 * B55: the text detector in .github/scripts/overlay-check.py.
 *
 * Every CI run so far (e.g. job 151928162322) ended INCONCLUSIVE: the screenshot taken while
 * recording scored 0.0013-0.0016 against a positive-control floor of 0.003, although the marker
 * text is plainly visible in it. The prompter text sits on a semi-transparent grey panel over the
 * camera image (B85 scrim), and the detector only counted white pixels next to near-BLACK ones
 * (luma <= 60). These tests feed it synthetic grey images (pure Python, no ffmpeg needed).
 */
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '../../../.github/scripts/overlay-check.py');

/** Runs Python that loads overlay-check.py as module `oc`, and returns its JSON output. */
function py(body) {
  const code = [
    'import importlib.util, json',
    `spec = importlib.util.spec_from_file_location("oc", ${JSON.stringify(SCRIPT)})`,
    'oc = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(oc)',
    'W, H = 360, 200',
    'def image(fill):',
    '    px = bytearray(W * H)',
    '    for y in range(H):',
    '        for x in range(W):',
    '            px[y * W + x] = fill(x, y)',
    '    return (W, H, bytes(px))',
    '# Strokes 3 px wide, 6 px apart, on rows 40-160: a stand-in for lines of bold marker text.',
    'def text(x, y): return 40 <= y < 160 and x % 9 < 3',
    body,
  ].join('\n');
  return JSON.parse(execFileSync('python3', ['-I', '-c', code], { encoding: 'utf8' }));
}

describe('overlay-check.py text detector (B55)', () => {
  it('sees white text on a mid-grey panel (the prompter scrim), well above the control floor', () => {
    const out = py(
      [
        'panel = image(lambda x, y: 250 if text(x, y) else 110)',
        'print(json.dumps({"d": oc.text_edge_density(panel), "floor": oc.CONTROL_MIN}))',
      ].join('\n'),
    );
    expect(out.d).toBeGreaterThan(out.floor * 5);
  });

  it('still sees white text on a black backdrop', () => {
    const out = py(
      [
        'black = image(lambda x, y: 250 if text(x, y) else 0)',
        'print(json.dumps({"d": oc.text_edge_density(black), "floor": oc.CONTROL_MIN}))',
      ].join('\n'),
    );
    expect(out.d).toBeGreaterThan(out.floor * 5);
  });

  it('scores a blocky scene with no text (pale and mid-tone areas) far below the leak limit', () => {
    const out = py(
      [
        '# Large flat blocks like the emulator camera scene: pale 230, mid 150, dark 70, black 0.',
        'def scene(x, y):',
        '    if y < 60: return 230',
        '    if x < 120: return 150',
        '    if x < 240: return 70 if y < 120 else 0',
        '    return 230',
        'clean = image(scene)',
        'panel = image(lambda x, y: 250 if text(x, y) else 110)',
        'c, p = oc.text_edge_density(clean), oc.text_edge_density(panel)',
        'print(json.dumps({"clean": c, "limit": p * oc.LEAK_RATIO}))',
      ].join('\n'),
    );
    expect(out.clean).toBeLessThan(out.limit / 5);
  });

  it('flags the same text pasted over that scene (a leaked overlay)', () => {
    const out = py(
      [
        'def scene(x, y):',
        '    if y < 60: return 230',
        '    if x < 120: return 150',
        '    if x < 240: return 70 if y < 120 else 0',
        '    return 230',
        '# Text over a translucent panel: the panel darkens the scene, the strokes are white.',
        'leaked = image(lambda x, y: 250 if text(x, y) else (scene(x, y) * 45 // 100 + 60 if 30 <= y < 170 else scene(x, y)))',
        'panel = image(lambda x, y: 250 if text(x, y) else 110)',
        'l, p = oc.text_edge_density(leaked), oc.text_edge_density(panel)',
        'print(json.dumps({"leaked": l, "limit": p * oc.LEAK_RATIO}))',
      ].join('\n'),
    );
    expect(out.leaked).toBeGreaterThan(out.limit);
  });

  it('flags a leak carrying a third of the screenshot\'s text (the prompter alone, without the controls)', () => {
    const out = py(
      [
        'def scene(x, y):',
        '    if y < 60: return 230',
        '    if x < 120: return 150',
        '    if x < 240: return 70 if y < 120 else 0',
        '    return 230',
        'def under(x, y): return scene(x, y) * 45 // 100 + 60 if 30 <= y < 170 else scene(x, y)',
        '# The screenshot: all the text on the translucent panel. The leak: every third stroke of it.',
        'shot = image(lambda x, y: 250 if text(x, y) else under(x, y))',
        'third = image(lambda x, y: 250 if (text(x, y) and x % 27 < 3) else under(x, y))',
        's, t = oc.text_edge_density(shot), oc.text_edge_density(third)',
        'print(json.dumps({"ratio": t / s, "third": t, "limit": s * oc.LEAK_RATIO}))',
      ].join('\n'),
    );
    expect(out.ratio).toBeGreaterThan(0.25);
    expect(out.ratio).toBeLessThan(0.45);
    expect(out.third).toBeGreaterThan(out.limit);
  });
});
