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
"""
import json
import math
import os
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
    skip_burn = os.path.exists(report) and "SKIP burnIn" in open(report, encoding="utf-8").read()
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


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # non-gating: report and carry on
        print(f"host check: ERROR {e}")
