#!/usr/bin/env python3
"""Host-side check of the media self-test outputs (run by selftest-android.sh / selftest-ios.sh).

Usage: selftest-verify.py <dir with clip.mp4, burnin.mp4, mux.mp4>

Uses ffprobe/ffmpeg only (no Python packages), so it runs on the stock CI runners. Checks what the
app cannot check on itself:
  - the outputs are shown portrait (rotation flag applied), like the clip;
  - captions are drawn: at 1.0 s the burned-in frame differs from the source in the caption band
    (lower position, centred at 70 % of the height) and not elsewhere;
  - audio timing on iOS (the app's own timing checks need Android's audio extractor): the burn-in
    keeps the clip's beep at 1000 ms, the mux places the WAV's beep at 700 ms, and the clip's own
    beep is gone after the mux.
Prints one PASS/FAIL line per check. Exit code 0 always: the step is non-gating while new.

Report-only (B118, never part of the "host check:" verdict, never an error exit): the Android-only
extra burn-ins. burnin-rtl.mp4 must have captions drawn in the caption band (as burnin.mp4), and in
burnin-highlight.mp4 the highlighted (yellow) word must move between 0.25 s ('one' lit) and 1.75 s
('four' lit); times from SELFTEST_HIGHLIGHT_CUE in src/features/diagnostics/mediaSelfTest.ts.
Lines start with "REPORT-ONLY"; a missing file prints a skip line (iOS never makes these files).
"""
import json
import math
import os
import re
import struct
import subprocess
import sys

W, H = 360, 640
CAPTION_Y = 0.70
TIMING_TOLERANCE_MS = 40


def run(args):
    return subprocess.run(args, check=True, capture_output=True).stdout


def probe(path):
    out = run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path])
    return json.loads(out)


def gray_frame(path, at_s):
    raw = run(["ffmpeg", "-v", "error", "-ss", str(at_s), "-i", path, "-frames:v", "1",
               "-vf", f"scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "gray", "-"])
    return raw[: W * H]


def shown_size(path):
    """Width and height of a decoded frame. ffmpeg applies the rotation flag when decoding, so
    this is the size a player shows (unlike the stream's stored width/height)."""
    pgm = run(["ffmpeg", "-v", "error", "-i", path, "-frames:v", "1", "-f", "image2pipe",
               "-vcodec", "pgm", "-pix_fmt", "gray", "-"])
    w, h = pgm.split(maxsplit=3)[1:3]
    return int(w), int(h)


def rgb_frame(path, at_s):
    raw = run(["ffmpeg", "-v", "error", "-ss", str(at_s), "-i", path, "-frames:v", "1",
               "-vf", f"scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    return raw[: W * H * 3]


def _yellow(px, i):
    r, g, b = px[i], px[i + 1], px[i + 2]
    return r > 190 and g > 160 and b < 120


def new_yellow_xs(src, out, y0, y1):
    """x of each pixel in the band that is highlight-yellow in `out` but not in the source frame
    (the test pattern has yellow of its own)."""
    xs = []
    for y in range(int(y0 * H), int(y1 * H)):
        for x in range(W):
            i = (y * W + x) * 3
            if _yellow(out, i) and not _yellow(src, i):
                xs.append(x)
    return xs


def band_diff(a, b, y0, y1):
    total, n = 0, 0
    for y in range(int(y0 * H), int(y1 * H)):
        row = y * W
        for x in range(0, W, 2):
            total += abs(a[row + x] - b[row + x])
            n += 1
    return total / max(1, n)


def audio(path, rate=16000):
    raw = run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"])
    n = len(raw) // 2
    return [s / 32768 for s in struct.unpack(f"<{n}h", raw[: n * 2])], rate


def onset_ms(samples, rate, threshold=0.05):
    for i, s in enumerate(samples):
        if abs(s) >= threshold:
            return i * 1000 / rate
    return None


def rms(samples, rate, a_ms, b_ms):
    a, b = int(a_ms * rate / 1000), int(b_ms * rate / 1000)
    seg = samples[a:b]
    return math.sqrt(sum(s * s for s in seg) / len(seg)) if seg else 0.0


def main():
    d = sys.argv[1]
    clip, burn, mux = (os.path.join(d, n) for n in ("clip.mp4", "burnin.mp4", "mux.mp4"))
    results = []

    def check(name, ok, detail):
        results.append(ok)
        print(f"{'PASS' if ok else 'FAIL'} host:{name}: {detail}")

    # The app skips the burn-in on the iOS Simulator (Apple simulator crash, see mediaSelfTest.ts);
    # its report then says "SKIP burnIn" and only the mux output is checked here.
    report = os.path.join(d, "report.txt")
    # Line start only: report-only lines ("REPORT-ONLY ... burnInRtl") must not match.
    skip_burn = os.path.exists(report) and re.search(r"^SKIP burnIn:", open(report, encoding="utf-8").read(), re.M) is not None
    if skip_burn:
        print("SKIP host:burnin: skipped by the app (iOS Simulator)")
    outputs = (("mux", mux),) if skip_burn else (("burnin", burn), ("mux", mux))
    needed = (clip,) + tuple(p for _, p in outputs)
    for path in needed:
        if not os.path.exists(path):
            check(os.path.basename(path), False, "file not found")
    if not all(os.path.exists(p) for p in needed):
        print("host check: FAIL (missing files)")
        return

    for name, path in outputs:
        info = probe(path)
        streams = ", ".join(
            f"{s['codec_type']}:{s.get('codec_name')}"
            + (f" {s.get('width')}x{s.get('height')}" if s["codec_type"] == "video" else f" {s.get('sample_rate')} Hz")
            + f" start {float(s.get('start_time', 0)):.3f}s dur {float(s.get('duration', 0)):.3f}s"
            for s in info["streams"]
        )
        print(f"info {name}: {streams}")

    for name, path in outputs:
        w, h = shown_size(path)
        check(f"{name}ShownSize", (w, h) == (W, H), f"shown as {w}x{h}, expected {W}x{H} (portrait)")

    if not skip_burn:
        src, out = gray_frame(clip, 1.0), gray_frame(burn, 1.0)
        caption = band_diff(src, out, CAPTION_Y - 0.04, CAPTION_Y + 0.04)
        top = band_diff(src, out, 0.05, 0.40)
        # Re-encoding alone changes pixels a little everywhere; a drawn caption changes its band a lot.
        check("captionsDrawn", caption > 12 and caption > 3 * max(top, 1),
              f"mean pixel change in caption band {caption:.1f}, in top band {top:.1f}")

        s, r = audio(burn)
        o = onset_ms(s, r)
        check("burnInAudioTiming", o is not None and abs(o - 1000) <= TIMING_TOLERANCE_MS,
              f"beep at {o if o is None else round(o)} ms, expected 1000 ms")
    s, r = audio(mux)
    o = onset_ms(s, r)
    check("muxAudioTiming", o is not None and abs(o - 700) <= TIMING_TOLERANCE_MS,
          f"beep at {o if o is None else round(o)} ms, expected 700 ms")
    left, placed = rms(s, r, 1000, 1100), rms(s, r, 700, 800)
    check("muxOldAudioRemoved", placed > 0 and left < placed * 0.1, f"level at 1000 ms {left:.4f} vs placed beep {placed:.4f}")
    print(f"host check: {'PASS' if all(results) else 'FAIL ' + str(results.count(False))}")



def report_only(d):
    """B118 extra burn-ins (Android). Never counted in the verdict above."""
    clip = os.path.join(d, "clip.mp4")

    def note(name, ok, detail):
        print(f"REPORT-ONLY {'PASS' if ok else 'FAIL'} host:{name}: {detail}")

    print("report-only (not part of the host check verdict):")
    rtl, hl = os.path.join(d, "burnin-rtl.mp4"), os.path.join(d, "burnin-highlight.mp4")
    for name, path in (("burnInRtl", rtl), ("burnInHighlight", hl)):
        if not os.path.exists(clip) or not os.path.exists(path):
            print(f"REPORT-ONLY SKIP host:{name}: {os.path.basename(path)} not found")
            continue
        try:
            if name == "burnInRtl":
                src, out = gray_frame(clip, 1.0), gray_frame(path, 1.0)
                caption = band_diff(src, out, CAPTION_Y - 0.04, CAPTION_Y + 0.04)
                top = band_diff(src, out, 0.05, 0.40)
                note("burnInRtlCaptionsDrawn", caption > 12 and caption > 3 * max(top, 1),
                     f"mean pixel change in caption band {caption:.1f}, in top band {top:.1f}")
            else:
                # The background moves (test pattern), so a plain band difference between the two
                # times proves nothing; the highlighted word's yellow must move to the right instead.
                y0, y1 = CAPTION_Y - 0.05, CAPTION_Y + 0.05
                a = new_yellow_xs(rgb_frame(clip, 0.25), rgb_frame(path, 0.25), y0, y1)
                b = new_yellow_xs(rgb_frame(clip, 1.75), rgb_frame(path, 1.75), y0, y1)
                ca = sum(a) / len(a) if a else None
                cb = sum(b) / len(b) if b else None
                ok = len(a) >= 30 and len(b) >= 30 and cb - ca > 40
                fmt = lambda c: "none" if c is None else f"{c:.0f}"
                note("burnInHighlightMoves", ok,
                     f"highlight pixels {len(a)} at 0.25 s (centre x {fmt(ca)}), {len(b)} at 1.75 s (centre x {fmt(cb)})")
        except Exception as e:  # report-only: never an error for the verdict
            print(f"REPORT-ONLY ERROR host:{name}: {e}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # non-gating: report and carry on
        print(f"host check: ERROR {e}")
    try:
        report_only(sys.argv[1])
    except Exception as e:  # report-only: never changes the verdict or the exit status
        print(f"REPORT-ONLY ERROR: {e}")
