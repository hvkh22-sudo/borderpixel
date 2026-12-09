#!/usr/bin/env python3
"""Summarize an iOS crash report (.ips): exception, the app-specific message and the crashing
thread's frames. The raw file is long and the CI log prints only its head, which ends before
the crashing thread. Usage: ips-summary.py <file.ips> [max_frames]. Never fails the job."""
import json
import sys


def main(path, max_frames=40):
    raw = open(path, encoding='utf-8', errors='replace').read()
    # Line 1 is a small JSON header; the rest is the report body.
    _, _, body = raw.partition('\n')
    try:
        r = json.loads(body)
    except ValueError as e:
        print(f'(could not parse {path}: {e})')
        return
    print(f"exception: {r.get('exception')}")
    print(f"termination: {r.get('termination', {}).get('indicator')}")
    for key in ('asi', 'asiSignatures', 'ktriageinfo', 'lastExceptionBacktrace'):
        if key in r and key != 'lastExceptionBacktrace':
            print(f'{key}: {json.dumps(r[key])[:1500]}')
    images = r.get('usedImages', [])

    def frame_text(f):
        img = images[f['imageIndex']] if 0 <= f.get('imageIndex', -1) < len(images) else {}
        name = img.get('name', '?')
        sym = f.get('symbol', f"+0x{f.get('imageOffset', 0):x}")
        loc = f" + {f['symbolLocation']}" if 'symbolLocation' in f else ''
        src = f" ({f['sourceFile']}:{f.get('sourceLine', '?')})" if 'sourceFile' in f else ''
        return f'{name}  {sym}{loc}{src}'

    if r.get('lastExceptionBacktrace'):
        print('last exception backtrace:')
        for i, f in enumerate(r['lastExceptionBacktrace'][:max_frames]):
            print(f'  {i:2} {frame_text(f)}')
    idx = r.get('faultingThread')
    threads = r.get('threads', [])
    if idx is None or idx >= len(threads):
        print('(no faulting thread)')
        return
    t = threads[idx]
    print(f"crashing thread {idx}: {t.get('name', '')} {t.get('queue', '')}")
    for i, f in enumerate(t.get('frames', [])[:max_frames]):
        print(f'  {i:2} {frame_text(f)}')


if __name__ == '__main__':
    try:
        main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 40)
    except Exception as e:  # noqa: BLE001 - diagnostics only
        print(f'(ips summary failed: {e})')
