#!/usr/bin/env python3
"""B101: compare two sets of raw store screenshots pixel by pixel (report only).

Job compare-apps of promptly-store-screenshots runs it on the en/he iPhone and iPad captures of two
store runs of the same commit, one that reused promptly-ci's simulator app and one that built the
app itself, to prove both apps give the same PNGs.

    python3 compareShots.py --a DIR --a-label TEXT --b DIR --b-label TEXT [--tolerance 8]
    python3 compareShots.py --self-test        (no Pillow needed)

Compares the top-level store-*.png files of both folders by name. Per shot: IDENTICAL, SAME within
the tolerance (no channel differs by more than --tolerance, default 8 of 255), DIFFERENT (how many
pixels differ by more than the tolerance, the largest channel difference and the box around them),
SIZE DIFFERS, or ONLY IN one set. Writes the table to $GITHUB_STEP_SUMMARY when set. Always exits 0
after a comparison (nothing gates on it); 2 on bad arguments. Pillow is needed only to read PNGs.
"""
import argparse
import glob
import os
import sys


def pair_names(names_a, names_b):
    """Sorted (name, in_a, in_b) for the union of both name sets."""
    a, b = set(names_a), set(names_b)
    return [(n, n in a, n in b) for n in sorted(a | b)]


def summarize(hist, tolerance):
    """From a 256-bin histogram of per-pixel largest channel differences: (pixels over the
    tolerance, largest difference, total pixels)."""
    if len(hist) != 256:
        raise ValueError('expected a 256-bin histogram')
    over = sum(hist[tolerance + 1:])
    biggest = max((i for i, c in enumerate(hist) if c), default=0)
    return over, biggest, sum(hist)


def verdict(over, biggest, total, tolerance, box=None):
    if biggest == 0:
        return 'IDENTICAL', ''
    if over == 0:
        return 'SAME', f'within tolerance (largest channel difference {biggest} <= {tolerance})'
    pct = 100.0 * over / total if total else 0.0
    where = f', box {box[0]},{box[1]}-{box[2]},{box[3]}' if box else ''
    return 'DIFFERENT', f'{over} px ({pct:.3f} %) differ by more than {tolerance}, largest channel difference {biggest}{where}'


def compare_files(path_a, path_b, tolerance):
    from PIL import Image, ImageChops  # only needed for real files

    with Image.open(path_a) as ia, Image.open(path_b) as ib:
        a, b = ia.convert('RGB'), ib.convert('RGB')
    if a.size != b.size:
        return 'SIZE DIFFERS', f'{a.size[0]}x{a.size[1]} vs {b.size[0]}x{b.size[1]}'
    r, g, bl = ImageChops.difference(a, b).split()
    peak = ImageChops.lighter(ImageChops.lighter(r, g), bl)
    over, biggest, total = summarize(peak.histogram(), tolerance)
    box = peak.point(lambda v: 255 if v > tolerance else 0).getbbox() if over else None
    status, note = verdict(over, biggest, total, tolerance, box)
    return status, f'{a.size[0]}x{a.size[1]}' + (f', {note}' if note else '')


def shots(folder):
    return sorted(os.path.basename(p) for p in glob.glob(os.path.join(folder, 'store-*.png')))


def run(args):
    rows = []
    for name, in_a, in_b in pair_names(shots(args.a), shots(args.b)):
        if not in_a or not in_b:
            rows.append((name, f'ONLY IN {"A" if in_a else "B"}', ''))
            continue
        try:
            status, note = compare_files(os.path.join(args.a, name), os.path.join(args.b, name), args.tolerance)
        except Exception as e:  # report only: one unreadable file must not hide the others
            status, note = 'ERROR', str(e)
        rows.append((name, status, note))
    print(f'compareShots: A = {args.a_label}')
    print(f'compareShots: B = {args.b_label}')
    for name, status, note in rows:
        print(f'{status:12} {name}{"  " + note if note else ""}')
    counts = {}
    for _, status, _ in rows:
        counts[status] = counts.get(status, 0) + 1
    total_line = ', '.join(f'{k}: {v}' for k, v in sorted(counts.items())) or 'no store-*.png files in either set'
    print(f'compareShots: {total_line}')
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as f:
            f.write('### Reused vs built app: raw screenshots (B101, report only)\n\n')
            f.write(f'- A: {args.a_label}\n- B: {args.b_label}\n- {total_line}\n\n')
            f.write('| Shot | Result | Detail |\n|---|---|---|\n')
            for name, status, note in rows:
                f.write(f'| {name} | {status} | {note} |\n')
            f.write('\n')
    return 0


def self_test():
    failures = []

    def check(label, got, want):
        if got != want:
            failures.append(f'{label}: got {got!r}, want {want!r}')

    check('pairs', pair_names(['store-en-1.png', 'store-en-2.png'], ['store-en-2.png', 'store-he-1.png']),
          [('store-en-1.png', True, False), ('store-en-2.png', True, True), ('store-he-1.png', False, True)])
    same = [100] + [0] * 255
    check('identical', verdict(*summarize(same, 8), 8), ('IDENTICAL', ''))
    small = [90, 0, 0, 10] + [0] * 252
    check('within tolerance', verdict(*summarize(small, 8), 8)[0], 'SAME')
    big = [96] + [0] * 199 + [4] + [0] * 55
    over, biggest, total = summarize(big, 8)
    check('summary', (over, biggest, total), (4, 200, 100))
    status, note = verdict(over, biggest, total, 8, (1, 2, 3, 4))
    check('different', status, 'DIFFERENT')
    check('different note', note, '4 px (4.000 %) differ by more than 8, largest channel difference 200, box 1,2-3,4')
    edge = [0] * 8 + [5] + [0] * 247
    check('exactly the tolerance', summarize(edge, 8)[0], 0)
    try:
        summarize([1, 2], 8)
        failures.append('short histogram: no error')
    except ValueError:
        pass
    for f in failures:
        print(f'FAIL {f}')
    print('compareShots self-test: ' + ('FAIL' if failures else 'ok'))
    return 1 if failures else 0


def main(argv):
    if argv[1:] == ['--self-test']:
        return self_test()
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--a', required=True)
    p.add_argument('--a-label', required=True)
    p.add_argument('--b', required=True)
    p.add_argument('--b-label', required=True)
    p.add_argument('--tolerance', type=int, default=8)
    try:
        args = p.parse_args(argv[1:])
    except SystemExit:
        return 2
    if not 0 <= args.tolerance <= 254 or not os.path.isdir(args.a) or not os.path.isdir(args.b):
        print('compareShots: --a and --b must be folders, --tolerance 0-254', file=sys.stderr)
        return 2
    return run(args)


if __name__ == '__main__':
    sys.exit(main(sys.argv))
