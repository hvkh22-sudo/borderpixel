#!/usr/bin/env python3
"""B112 (AI readiness, report only): does the prebuilt iOS app carry the App Attest entitlement?

Usage (from promptly/, after `expo prebuild --platform ios`):  python3 ../.github/scripts/appattest-entitlement.py ios

Reads every *.entitlements file under ios/<target>/ (not Pods) and reports whether
com.apple.developer.devicecheck.appattest-environment is set, as a ::notice:: and in the job summary.
Always exits 0: AI is OFF in the launch build, so a missing entitlement is expected today and must not
fail CI. It matters once AI is turned on (docs/architecture/ai-proxy.md, founder item F2).
"""
import glob
import os
import plistlib
import sys

KEY = 'com.apple.developer.devicecheck.appattest-environment'


def main(argv):
    root = argv[1] if len(argv) > 1 else 'ios'
    files = sorted(f for f in glob.glob(os.path.join(root, '*', '*.entitlements')) if '/Pods/' not in f)
    lines = []
    if not files:
        lines.append(f'App Attest entitlement: MISSING (no .entitlements file under {root}/*/ after prebuild)')
    for f in files:
        try:
            with open(f, 'rb') as fh:
                ent = plistlib.load(fh)
        except Exception as e:  # report only: an unreadable file is reported, not fatal
            lines.append(f'App Attest entitlement: UNKNOWN ({f} not readable as a plist: {e})')
            continue
        if KEY in ent:
            lines.append(f'App Attest entitlement: PRESENT in {f} ({KEY} = {ent[KEY]!r})')
        else:
            keys = ', '.join(sorted(ent)) or 'none'
            lines.append(f'App Attest entitlement: MISSING in {f} (keys: {keys})')
    note = 'report only; needed once AI is on: docs/architecture/ai-proxy.md, founder item F2'
    for line in lines:
        print(f'::notice::{line} ({note})')
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a') as fh:
            for line in lines:
                fh.write(f'- {line} ({note})\n')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
