#!/usr/bin/env python3
"""B65: the UDID of one exact simulator: device model name + runtime name, never "the first iPhone of
the newest runtime" (that changes the model, screen size and screenshots when the runner image changes).

Usage:  xcrun simctl list -j | python3 ios-sim-udid.py "iPhone 17 Pro" "iOS 26.5"

Prints the UDID on stdout and one line about the choice on stderr. Exits 1, with the available
runtimes and the devices of the wanted runtime on stderr, when the runtime or the device is missing;
the caller decides whether that is an error (iPhone) or a skip (iPad, non-gating).
"""
import json
import sys


def runtime_matches(r, runtime):
    """Exact name ("iOS 26.5"), or the same platform with that version or a patch of it ("26.5.1").
    The pinned name was read from Maestro's device line, not from simctl's JSON, so a patch-level
    runtime name must not fail the job; the chosen runtime is printed either way."""
    if r.get('name') == runtime:
        return True
    platform, _, version = runtime.partition(' ')
    name = r.get('name', '')
    rv = str(r.get('version', ''))
    return bool(version) and name.startswith(platform + ' ') and (rv == version or rv.startswith(version + '.'))


def pick(data, device, runtime):
    available = [r for r in data.get('runtimes', []) if r.get('isAvailable', True)]
    exact = [r for r in available if r.get('name') == runtime]
    runtimes = exact or [r for r in available if runtime_matches(r, runtime)]
    devices = data.get('devices', {})
    found = []
    for r in runtimes:
        for d in devices.get(r.get('identifier', ''), []):
            if d.get('name') == device and d.get('isAvailable', True):
                found.append((d, r))
    return runtimes, found


def main(argv):
    if len(argv) != 3:
        print('usage: ios-sim-udid.py "<device name>" "<runtime name>"  (simctl list -j on stdin)', file=sys.stderr)
        return 2
    device, runtime = argv[1], argv[2]
    try:
        data = json.load(sys.stdin)
    except ValueError as e:
        print(f'ios-sim-udid: simctl list -j output is not JSON: {e}', file=sys.stderr)
        return 1
    runtimes, found = pick(data, device, runtime)
    if not found:
        avail = sorted(r.get('name', '?') for r in data.get('runtimes', []) if r.get('isAvailable', True))
        print(f'ios-sim-udid: no available "{device}" on runtime "{runtime}".', file=sys.stderr)
        print(f'  available runtimes: {", ".join(avail) or "none"}', file=sys.stderr)
        for r in runtimes:
            names = sorted(d.get('name', '?') for d in data.get('devices', {}).get(r.get('identifier', ''), []))
            print(f'  devices on {r.get("name")}: {", ".join(names) or "none"}', file=sys.stderr)
        return 1
    d, r = found[0]
    if len(found) > 1:
        print(f'ios-sim-udid: {len(found)} matching simulators; using the first ({d["udid"]})', file=sys.stderr)
    print(f'ios-sim-udid: {device} on {r.get("name")} (build {r.get("buildversion", "?")}): {d["udid"]}', file=sys.stderr)
    print(d['udid'])
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
