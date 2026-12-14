#!/usr/bin/env python3
"""B70: check on which side flow 19's safe-zone guide draws its wide band.

Flow 19 (.maestro/19-safe-zone.yaml) takes a screenshot of the record screen with the safe-zone guide
on, once with the system in Hebrew and once in English (hebrew-android.sh). The wide band (the other
apps' like/comment/share column) must be on the PHYSICAL RIGHT in both languages; an RTL layout bug
would mirror it to the left.

The guide (src/features/recording/SafeZoneGuide.tsx) shades its bands with 10 % white over the camera
preview, so a band shows as a brightness step at its inner edge, all along the band's height. This
script ports the band geometry of src/features/recording/safeZones.ts (cover-scaled 9:16 frame,
right 15 %, left 5 %, side bands between top 12 % and bottom 22 %), assumes the record view fills the
screenshot, and measures the step at the inner edge where the bands should be and where a mirrored
layout would put them. On a tall phone the 5 % left band is cropped away entirely, so there the
check is "a band at the right edge, none at the left edge".

How a step counts (B70 tuning, wave 7): the step is measured ROW BY ROW, and what decides is how
consistently it points the band's way. A white veil brightens every row it covers, so at the band's
inner edge nearly every row steps up into the band; a scene edge, text or noise steps either way and
rarely at that exact column all along the band. "Net share" = share of rows that step at least
ROW_STEP into the band minus share that step at least ROW_STEP the other way. The first version
averaged the rows and compared the result with 3x the median column-to-column change of the whole
profile; on the real CI shots (run 49214478754, job 151409784803) the record screen's prompter panel
and text made that bar 5.2-5.6 while the band's averaged step was 3.1-3.3, so both shots were
UNCLEAR although the band is visibly on the right. A mirrored image still fails: its expected edge has
a net share near 0 and the mirrored edge carries the band (src/__tests__/maestroSafeZoneCheck.test.ts
runs both, on shots decoded from that job's log).

Verdicts per image: PASS (band where expected), MIRRORED (the step is at the mirrored edge instead),
UNCLEAR (no clear step either way, e.g. a very bright scene), or MISSING (no screenshot).
REPORT ONLY: it prints `::warning::` for anything but PASS and always exits 0. Promote it to a gate
only after it has given PASS on real runs.

Usage: safe-zone-side.py [--mirror] IMAGE [IMAGE ...]   (Android CI: e2e/he/screenshot-19-safe-zone-{he,en}.png)
       safe-zone-side.py --self-test                    (synthetic images; exit 1 on a wrong verdict)
--mirror flips each image left to right before the check (tests: a mirrored real shot must not pass).
IMAGE may also be a binary PGM (.pgm, or gzipped .pgm.gz), read without Pillow or ImageMagick.
Images are read with Pillow when installed, else with ImageMagick (`magick` / `convert`).
"""
import gzip
import os
import random
import shutil
import subprocess
import sys

# src/features/recording/safeZones.ts SAFE_ZONE (keep in sync).
SAFE_ZONE = {"top": 0.12, "bottom": 0.22, "right": 0.15, "left": 0.05}
FRAME_ASPECT = 9 / 16
# Width the screenshot is scaled to before measuring (1080 px wide screenshots → 4 px per column).
WORK_WIDTH = 270
# Smallest step (0-255 luma) a ROW needs to count as stepping one way. A 10 % white veil over a scene of
# luma v adds 0.1 * (255 - v): 17 at v = 80, 5.5 at v = 200; under the record screen's prompter panel
# the CI shots show about 2.
ROW_STEP = 1.0
# Net share of rows (see the docstring) an edge needs for a verdict, and its lead over the other edge.
# Measured on job 151409784803's shots (decoded from the log's 360 px JPEGs): expected edge 0.68 (he)
# and 0.78 (en), mirrored edge about 0, a screen without the guide (home) 0.07-0.17; the self-test's
# noisy scene without a band about 0.35 (its left-to-right brightness gradient alone).
MIN_NET = 0.5
MIN_LEAD = 0.25


def side_bands(w, h):
    """safeZoneBands() for the left and right bands: {side: (x0, x1, y0, y1)}, clipped to the screen."""
    if w <= 0 or h <= 0 or w > h:
        return {}
    scale = max(w / FRAME_ASPECT, h)
    frame_h = scale
    frame_w = scale * FRAME_ASPECT
    fx = (w - frame_w) / 2
    fy = (h - frame_h) / 2
    middle_y = fy + frame_h * SAFE_ZONE["top"]
    middle_h = frame_h * (1 - SAFE_ZONE["top"] - SAFE_ZONE["bottom"])
    raw = {
        "left": (fx, fx + frame_w * SAFE_ZONE["left"]),
        "right": (fx + frame_w * (1 - SAFE_ZONE["right"]), fx + frame_w),
    }
    out = {}
    for side, (x0, x1) in raw.items():
        x0, x1 = max(0.0, x0), min(float(w), x1)
        y0, y1 = max(0.0, middle_y), min(float(h), middle_y + middle_h)
        if x1 - x0 > 0.5 and y1 - y0 > 0.5:
            out[side] = (x0, x1, y0, y1)
    return out


def row_steps(lum, edge, band_side, k, y0, y1):
    """Per row: brightness inside the band minus outside, in k-column windows one column away from
    `edge`. band_side 'right': the band lies right of the edge; 'left': left of it. [] when out of range."""
    w = len(lum[0]) if lum else 0
    e = int(round(edge))
    if e - 1 - k < 0 or e + 1 + k > w:
        return []
    out = []
    for row in lum[y0:y1]:
        r = sum(row[e + 1 : e + 1 + k]) / k
        l = sum(row[e - 1 - k : e - 1]) / k
        out.append(r - l if band_side == "right" else l - r)
    return out


def net_share(steps):
    """Share of rows stepping at least ROW_STEP into the band minus share stepping that much the other way."""
    if not steps:
        return 0.0
    up = sum(1 for s in steps if s >= ROW_STEP)
    down = sum(1 for s in steps if s <= -ROW_STEP)
    return (up - down) / len(steps)


def median(values):
    v = sorted(values)
    return v[len(v) // 2] if v else 0.0


def analyze(lum):
    """lum: list of rows of 0-255 luma. Returns (verdict, details)."""
    h = len(lum)
    w = len(lum[0]) if h else 0
    bands = side_bands(w, h)
    if "right" not in bands:
        return "UNCLEAR", "no side bands for a %dx%d (landscape?) screenshot" % (w, h)
    x0, x1, y0, y1 = bands["right"]
    # Stay clear of the band's top and bottom ends (status bar, controls).
    margin = (y1 - y0) * 0.05
    ya, yb = int(y0 + margin), int(y1 - margin)
    k = max(2, int(w * 0.015))
    # Inner edges: where the bands start (expected) and where a mirrored layout would put them.
    expected = row_steps(lum, x0, "right", k, ya, yb)
    mirrored = row_steps(lum, w - x0, "left", k, ya, yb)
    if "left" in bands:
        lx1 = bands["left"][1]
        expected += row_steps(lum, lx1, "left", k, ya, yb)
        mirrored += row_steps(lum, w - lx1, "right", k, ya, yb)
    if not expected or not mirrored:
        return "UNCLEAR", "band edges fall outside the measurable range"
    e, m = net_share(expected), net_share(mirrored)
    details = "net share of rows stepping into the band: expected edge(s) %.2f, mirrored edge(s) %.2f, needed %.2f and a lead of %.2f; median step %.1f / %.1f (w=%d, h=%d)" % (
        e, m, MIN_NET, MIN_LEAD, median(expected), median(mirrored), w, h)
    if e >= MIN_NET and e >= m + MIN_LEAD:
        return "PASS", details
    if m >= MIN_NET and m >= e + MIN_LEAD:
        return "MIRRORED", details
    return "UNCLEAR", details


def resize_rows(lum, width):
    """Nearest-neighbour resize to `width` columns, keeping the aspect ratio (PGM input only)."""
    h, w = len(lum), len(lum[0])
    if w == width:
        return lum
    nh = max(1, round(h * width / w))
    return [[lum[min(h - 1, y * h // nh)][min(w - 1, x * w // width)] for x in range(width)] for y in range(nh)]


def load_luma(path):
    """The image as rows of luma, scaled to WORK_WIDTH columns."""
    if path.endswith(".pgm") or path.endswith(".pgm.gz"):
        opener = gzip.open if path.endswith(".gz") else open
        with opener(path, "rb") as f:
            return resize_rows(parse_pgm(f.read()), WORK_WIDTH)
    try:
        from PIL import Image  # type: ignore

        img = Image.open(path).convert("L")
        h = max(1, round(img.height * WORK_WIDTH / img.width))
        img = img.resize((WORK_WIDTH, h))
        px = img.tobytes()
        return [list(px[i * WORK_WIDTH : (i + 1) * WORK_WIDTH]) for i in range(h)]
    except ImportError:
        pass
    tool = shutil.which("magick") or shutil.which("convert")
    if not tool:
        raise RuntimeError("neither Pillow nor ImageMagick is available to read the image")
    data = subprocess.run(
        [tool, path, "-colorspace", "Gray", "-resize", "%dx" % WORK_WIDTH, "-depth", "8", "pgm:-"],
        check=True, capture_output=True).stdout
    return parse_pgm(data)


def parse_pgm(data):
    fields, pos = [], 0
    while len(fields) < 4:
        while data[pos:pos + 1].isspace():
            pos += 1
        if data[pos:pos + 1] == b"#":
            pos = data.index(b"\n", pos) + 1
            continue
        end = pos
        while not data[end:end + 1].isspace():
            end += 1
        fields.append(data[pos:end])
        pos = end
    if fields[0] != b"P5" or int(fields[3]) > 255:
        raise RuntimeError("unexpected PGM header %r" % fields)
    w, h = int(fields[1]), int(fields[2])
    pix = data[pos + 1 : pos + 1 + w * h]
    return [list(pix[i * w : (i + 1) * w]) for i in range(h)]


def synthetic(w, h, band="right", seed=1):
    """A noisy camera-like scene with the guide's 10 % white bands drawn on the given side."""
    rnd = random.Random(seed)
    lum = [[min(255.0, max(0.0, 60 + 70 * x / w + 30 * ((y // 40) % 2) + rnd.gauss(0, 6))) for x in range(w)] for y in range(h)]
    for side, (x0, x1, y0, y1) in side_bands(w, h).items():
        if band == "none":
            break
        if band == "mirrored":
            x0, x1 = w - x1, w - x0
        for y in range(int(y0), int(y1)):
            for x in range(int(x0), int(x1)):
                lum[y][x] += 0.10 * (255 - lum[y][x])
    return lum


def self_test():
    cases = [
        # (w, h, band drawn, expected verdict): a tall phone (left band cropped) and a 9:16 screen.
        (270, 600, "right", "PASS"), (270, 600, "mirrored", "MIRRORED"), (270, 600, "none", "UNCLEAR"),
        (270, 480, "right", "PASS"), (270, 480, "mirrored", "MIRRORED"), (270, 480, "none", "UNCLEAR"),
    ]
    bad = 0
    for i, (w, h, band, want) in enumerate(cases):
        got, details = analyze(synthetic(w, h, band, seed=i + 1))
        ok = got == want
        bad += not ok
        print("%s %dx%d band=%s: %s (want %s) %s" % ("ok  " if ok else "FAIL", w, h, band, got, want, details))
    # The PGM reader (ImageMagick path) on a tiny image.
    pgm = b"P5\n# c\n3 2\n255\n" + bytes([0, 128, 255, 1, 2, 3])
    if parse_pgm(pgm) != [[0, 128, 255], [1, 2, 3]]:
        print("FAIL parse_pgm")
        bad += 1
    return 1 if bad else 0


def main(argv):
    if argv[1:] == ["--self-test"]:
        return self_test()
    args = argv[1:]
    mirror = "--mirror" in args
    args = [a for a in args if a != "--mirror"]
    if not args:
        print(__doc__)
        return 0
    for path in args:
        name = os.path.basename(path)
        if not os.path.isfile(path):
            print("::warning::safe-zone side (B70, report only): %s is missing; flow 19 took no screenshot there" % path)
            continue
        try:
            lum = load_luma(path)
            if mirror:
                lum = [row[::-1] for row in lum]
            verdict, details = analyze(lum)
        except Exception as e:  # report only: never fail the job
            print("::warning::safe-zone side (B70, report only): could not read %s: %s" % (path, e))
            continue
        line = "safe-zone side %s%s: %s (%s)" % (name, " (mirrored by --mirror)" if mirror else "", verdict, details)
        print(line if verdict == "PASS" else "::warning::%s; the wide band must be on the physical right (report only)" % line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
