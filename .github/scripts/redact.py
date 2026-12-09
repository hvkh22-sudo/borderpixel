#!/usr/bin/env python3
"""Filter for tool output in a PUBLIC repository's CI logs.

eas-cli and the App Store Connect checks can print the Apple team name (a person's name on an
Individual account), an Apple ID e-mail or the Expo account name. GitHub only masks secret values,
not these, so every line from those tools goes through this filter before it reaches the log.
Usage: <command> 2>&1 | python3 -u .github/scripts/redact.py
"""
import re
import sys

HIDE = re.compile(r"(?i)(team|apple ?id|@|e-?mail|owner|username|logged in as|provider|account name)")
EXPO_ACCOUNT = re.compile(r"(expo\.dev/(?:accounts|@))/[^/\s]+")
# Build download links: the binary may be fetchable without signing in, and its signing profile
# carries the Apple team name. Hide any expo.dev/artifacts link and any URL to an app binary.
ARTIFACT = re.compile(r"https?://\S*(?:/artifacts/|\.(?:ipa|aab|apk)\b)\S*", re.IGNORECASE)


def redact(line: str) -> str:
    line = ARTIFACT.sub("[download link hidden]", line)
    line = EXPO_ACCOUNT.sub(r"\1/***", line)
    if HIDE.search(line):
        return "[line hidden: account detail]"
    return line


def main() -> None:
    for raw in sys.stdin:
        sys.stdout.write(redact(raw.rstrip("\n")) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
