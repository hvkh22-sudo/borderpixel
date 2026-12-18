#!/usr/bin/env python3
"""B55: emulator evidence that the prompter overlay is absent from a recorded take.

Usage: overlay-check.py <recorded take .mp4> <screenshot taken while recording .png>

Uses ffprobe/ffmpeg only (no Python packages), like selftest-verify.py. Text is measured as "text-edge
density": the share of pixels that are near-white (luma >= WHITE) with a pixel at least CONTRAST darker
at most EDGE_PX pixels to the left or right of them, after scaling every image to WIDTH pixels wide.
Dense prompter text scores high; a camera image (here the emulator's rendered virtual scene, large flat
blocks) scores low. The edge is relative, not "next to near-black": the prompter text sits on a
semi-transparent grey panel over the camera image (B85 scrim), and with a near-black rule (luma <= 60)
the screenshot scored 0.0013-0.0016 on every CI run, under CONTROL_MIN, so every run was INCONCLUSIVE
although the marker was plainly visible. With the relative edge, on the CI images of job 151928162322:
screenshot 0.0286, recorded frame 0.0008 (3 % of the control); the same frame with four lines of the
marker drawn on a translucent grey box (ffmpeg drawtext, i.e. the prompter text alone leaking, without
the controls the screenshot also has) 0.0100 (35 %). LEAK_RATIO sits between the two.

  - Positive control: the screenshot (marker text over the camera image, as the creator sees it) must
    score at least CONTROL_MIN, otherwise the detector cannot see the marker and the result is
    INCONCLUSIVE (exit 2).
  - The check: every sampled frame of the recorded file must score at most LEAK_RATIO times the
    screenshot's score. A leaked overlay would bring the same text, so a similar score: FAIL (exit 1).
    The screenshot also holds the controls (timer, buttons, footnote), so the prompter text alone
    scores about a third of it; LEAK_RATIO is set well under that.
  - Otherwise PASS (exit 0).
Whole images are compared, not a band: the recorded frame and the screen are cropped differently, so
the text would not sit at the same place. The emulator's camera scene is flat blocks; a busy real
scene (fine print, foliage) could trip LEAK_RATIO, which is one more reason this stays emulator evidence
only (F12 is the real-device check); the printed numbers and the screenshot let a person judge. Prints one line per measurement and a final result line.

EMULATOR EVIDENCE ONLY: the emulator's virtual camera is not a phone's camera pipeline. The caller
(android-e2e-extra.sh) reads the final result line, not the exit code: B55 gates since N1
(2026-12-18), and only 'overlay check: PASS' passes it; FAIL and INCONCLUSIVE fail it.
"""
import json
import subprocess
import sys

WIDTH = 360
EDGE_PX = 3
WHITE = 200
CONTRAST = 100
CONTROL_MIN = 0.003
LEAK_RATIO = 0.15
SAMPLES = 5


def run(args):
    return subprocess.run(args, check=True, capture_output=True).stdout


def read_pgm(data):
    """(width, height, pixels) from binary PGM (P5) bytes as ffmpeg writes them (no comments)."""
    # Header tokens are parsed one by one: exactly ONE whitespace byte follows the maxval, and the pixel
    # data may start with bytes that look like whitespace (luma 9-13 or 32), so bytes.split() would eat them.
    fields, pos = [], 0
    while len(fields) < 4:
        while pos < len(data) and data[pos] in b" \t\n\r\x0b\x0c":
            pos += 1
        start = pos
        while pos < len(data) and data[pos] not in b" \t\n\r\x0b\x0c":
            pos += 1
        if start == pos:
            raise ValueError("not an 8-bit binary PGM")
        fields.append(data[start:pos])
    if fields[0] != b"P5" or int(fields[3]) > 255:
        raise ValueError("not an 8-bit binary PGM")
    w, h = int(fields[1]), int(fields[2])
    pixels = data[pos + 1: pos + 1 + w * h]
    if len(pixels) < w * h:
        raise ValueError("truncated PGM")
    return w, h, pixels


def gray(path, at_s=None):
    """One frame (or the image) as grayscale, WIDTH wide, height scaled to keep the aspect ratio."""
    args = ["ffmpeg", "-v", "error"]
    if at_s is not None:
        args += ["-ss", f"{at_s:.3f}"]
    args += ["-i", path, "-frames:v", "1", "-vf", f"scale={WIDTH}:-2", "-f", "image2pipe",
             "-vcodec", "pgm", "-pix_fmt", "gray", "-"]
    return read_pgm(run(args))


def text_edge_density(img):
    w, h, px = img
    hits = 0
    for y in range(h):
        row = px[y * w:(y + 1) * w]
        for x in range(w):
            if row[x] < WHITE:
                continue
            lo, hi = max(0, x - EDGE_PX), min(w, x + EDGE_PX + 1)
            if min(row[lo:hi]) <= row[x] - CONTRAST:
                hits += 1
    return hits / float(w * h)


def duration_s(path):
    out = json.loads(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", path]))
    return float(out["format"]["duration"])


def main(argv):
    if len(argv) != 3:
        print(__doc__.strip().splitlines()[2])
        return 2
    video, shot = argv[1], argv[2]
    try:
        control = text_edge_density(gray(shot))
        dur = duration_s(video)
    except (subprocess.CalledProcessError, ValueError, KeyError, OSError) as e:
        print(f"overlay check: INCONCLUSIVE (could not read the inputs: {e})")
        return 2
    print(f"info screenshot text-edge density {control:.5f} (positive control, needs >= {CONTROL_MIN})")
    if control < CONTROL_MIN:
        print("overlay check: INCONCLUSIVE (the marker text is not detectable in the screenshot)")
        return 2
    if dur <= 0.5:
        print(f"overlay check: INCONCLUSIVE (recorded file too short: {dur:.2f} s)")
        return 2
    limit = control * LEAK_RATIO
    worst = 0.0
    for i in range(SAMPLES):
        at = dur * (0.1 + 0.8 * i / max(1, SAMPLES - 1))
        try:
            score = text_edge_density(gray(video, at))
        except (subprocess.CalledProcessError, ValueError) as e:
            print(f"overlay check: INCONCLUSIVE (frame at {at:.2f} s could not be decoded: {e})")
            return 2
        worst = max(worst, score)
        print(f"{'PASS' if score <= limit else 'FAIL'} frame {at:.2f} s: text-edge density {score:.5f} (limit {limit:.5f})")
    if worst > limit:
        print(f"overlay check: FAIL (a recorded frame has {worst / control:.0%} of the screenshot's text edges; overlay text may be in the file)")
        return 1
    print(f"overlay check: PASS (recorded frames have at most {worst / control:.0%} of the screenshot's text edges; emulator evidence only)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
