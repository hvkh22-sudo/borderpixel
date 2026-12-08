#!/bin/sh
# Regenerates the media self-test fixtures (Diagnostics › Media self-test).
# clip.mp4: 2 s, 360x640, 30 fps H.264 test pattern; mono AAC, silent except a 1 kHz beep at 1.0-1.1 s.
# beep.wav: 1 s, 16 kHz mono 16-bit PCM, silent except a 1 kHz beep at 0.2-0.3 s.
# The expected onsets live in src/features/diagnostics/mediaSelfTest.ts (CLIP_BEEP_MS, WAV_BEEP_MS).
set -e
cd "$(dirname "$0")/.."
mkdir -p assets/selftest
ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=360x640:rate=30:duration=2" \
  -f lavfi -i "aevalsrc='if(between(t,1.0,1.1),0.5*sin(2*PI*1000*t),0)':s=44100:d=2" \
  -c:v libx264 -profile:v baseline -pix_fmt yuv420p -b:v 250k -g 30 -c:a aac -b:a 64k -ac 1 -shortest \
  -movflags +faststart assets/selftest/clip.mp4
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='if(between(t,0.2,0.3),0.5*sin(2*PI*1000*t),0)':s=16000:d=1" \
  -ac 1 -c:a pcm_s16le assets/selftest/beep.wav
