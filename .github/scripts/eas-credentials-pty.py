#!/usr/bin/env python3
"""One-time iOS signing setup in CI, without the founder's computer.

eas-cli creates a distribution certificate and an App Store provisioning profile only in
interactive mode (in --non-interactive mode it just fails when they are missing). With
EXPO_ASC_API_KEY_PATH / EXPO_ASC_KEY_ID / EXPO_ASC_ISSUER_ID set, interactive mode signs in to Apple
with the API key, so no Apple ID password or 2FA is needed. This script runs
`eas credentials:configure-build` in a pseudo-terminal and answers its questions.

Every output line goes through redact.py (public logs). Unknown questions are not guessed: the
script prints the question and stops, so a wrong answer can never be given silently.
Usage: python3 .github/scripts/eas-credentials-pty.py <eas-cli version> <profile>
"""
import os
import re
import subprocess
import sys

import pexpect  # installed by the workflow (pip install pexpect)

sys.path.insert(0, os.path.dirname(__file__))
from redact import redact  # noqa: E402

# (question pattern, key to press). Confirm prompts take a single y/n key.
ANSWERS = [
    (r"Generate a new Apple Distribution Certificate\?", "y"),
    (r"Generate a new Apple Provisioning Profile\?", "y"),
    (r"Reuse this distribution certificate\?", "y"),
    (r"Would you like to reuse the original profile\?", "y"),
    (r"set up Push Notifications", "n"),
    (r"Do you want to log in to your Apple account\?", "y"),
]
DONE = r"(Build credentials for .* are set up|All credentials are ready to build|is set up for builds)"
QUESTION = r"\?\s*(›|\(Y/n\)|\(y/N\))"


def main() -> int:
    version, profile = sys.argv[1], sys.argv[2]
    # `eas` is the locked eas-cli the workflow put on PATH (.github/tools/eas-cli).
    out = subprocess.run(["eas", "--version"], capture_output=True, text=True).stdout
    found = next((l for l in out.splitlines() if l.startswith("eas-cli/")), out.strip())
    if not found.startswith(f"eas-cli/{version} "):
        print(f"eas-cli on PATH is '{found}', expected {version}", flush=True)
        return 1
    cmd = f"eas credentials:configure-build --platform ios --profile {profile}"
    child = pexpect.spawn("/bin/bash", ["-c", cmd], encoding="utf-8", timeout=600,
                          dimensions=(50, 200), env={**os.environ, "FORCE_COLOR": "0"})
    patterns = [p for p, _ in ANSWERS] + [DONE, QUESTION, pexpect.EOF, pexpect.TIMEOUT]
    asked = 0
    while True:
        i = child.expect(patterns)
        for line in (child.before or "").splitlines():
            print(redact(line), flush=True)
        if i < len(ANSWERS):
            answer = ANSWERS[i][1]
            print(redact(f"[answered '{answer}' to: {child.after.strip()}]"), flush=True)
            # prompts' confirm submits on the y/n key itself; an extra Enter would answer the next one.
            child.send(answer)
            asked += 1
            if asked > 20:
                print("STOP: too many questions; something loops", flush=True)
                child.terminate(force=True)
                return 1
            continue
        if i == len(ANSWERS):
            print("credentials: set up", flush=True)
            child.expect(pexpect.EOF, timeout=120)
            child.close()
            return 0 if child.exitstatus in (0, None) else child.exitstatus
        if i == len(ANSWERS) + 1:
            tail = re.sub(r"\s+", " ", (child.before or "")[-200:])
            print(redact(f"STOP: unknown question, not answered: {tail} {child.after}"), flush=True)
            child.terminate(force=True)
            return 2
        if i == len(ANSWERS) + 2:
            child.close()
            code = child.exitstatus if child.exitstatus is not None else 1
            print(f"eas-cli exited with {code}", flush=True)
            return code
        print("STOP: no output for 10 minutes", flush=True)
        child.terminate(force=True)
        return 3


if __name__ == "__main__":
    sys.exit(main())
