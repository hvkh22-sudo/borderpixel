#!/usr/bin/env python3
"""B45 gate from a Maestro JUnit report, flow by flow (used by ios-e2e.sh for gate `new-flows`).

The flows a gate expects are the .maestro/*.yaml files whose header lists TAG under `tags:`. Each of them
must have a passing testcase in the report; a missing report, an unreadable one or a missing testcase
counts as a failure (Maestro stopped early). Flows named with --non-gating are printed but do not
change the result, so one slow flow can stay measured while the rest of its step gates.

Usage: junit-gate.py REPORT FLOWS_DIR TAG [--non-gating NAME ...]
Prints one line per flow ("<flow>: PASS|FAIL|MISSING (gating|non-gating)") and exits 0 when every
gating flow passed, 1 otherwise.
"""
import fnmatch
import os
import sys
import xml.etree.ElementTree as ET


def workspace_globs(flows_dir):
    """The `flows:` globs of FLOWS_DIR/config.yaml (Maestro runs only files matching them); ["*.yaml"] without."""
    globs, in_flows = [], False
    try:
        with open(os.path.join(flows_dir, "config.yaml"), encoding="utf-8") as f:
            for line in f:
                if line.startswith("flows:"):
                    in_flows = True
                elif in_flows and line.startswith("  - "):
                    globs.append(line[4:].strip().strip("\"'"))
                elif in_flows and line.strip() and not line.startswith(" "):
                    in_flows = False
    except OSError:
        pass
    return globs or ["*.yaml"]


def tagged_flows(flows_dir, tag):
    """Flow names (file stems) that the workspace runs and whose header (before the first `---`)
    lists `tag` under `tags:`."""
    names = []
    globs = workspace_globs(flows_dir)
    for entry in sorted(os.listdir(flows_dir)):
        if not entry.endswith(".yaml") or entry == "config.yaml":
            continue
        if not any(fnmatch.fnmatch(entry, g) for g in globs):
            continue
        in_tags = False
        with open(os.path.join(flows_dir, entry), encoding="utf-8") as f:
            for line in f:
                if line.strip() == "---":
                    break
                if line.startswith("tags:"):
                    in_tags = True
                    continue
                if in_tags:
                    if line.startswith("  - "):
                        if line[4:].strip() == tag:
                            names.append(entry[:-5])
                            break
                    elif line.strip() and not line.startswith(" "):
                        in_tags = False
    return names


def results(report):
    """{flow: PASS|FAIL} from a Maestro JUnit file; None when it cannot be read."""
    try:
        root = ET.parse(report).getroot()
    except (ET.ParseError, OSError):
        return None
    out = {}
    for case in root.iter("testcase"):
        name = case.get("name") or case.get("id") or "?"
        failed = case.find("failure") is not None or case.find("error") is not None
        failed = failed or (case.get("status") or "").upper() in {"ERROR", "FAILURE", "FAILED"}
        skipped = case.find("skipped") is not None
        out[name] = "FAIL" if failed or skipped else "PASS"
    return out


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2
    report, flows_dir, tag = argv[0], argv[1], argv[2]
    rest = argv[3:]
    non_gating = set()
    if rest:
        if rest[0] != "--non-gating":
            print("unknown argument: %s" % rest[0])
            return 2
        non_gating = set(rest[1:])
    expected = tagged_flows(flows_dir, tag)
    unknown = sorted(non_gating - set(expected))
    if unknown:
        # A renamed or untagged flow must not silently leave the exemption list pointing at nothing.
        print("::warning::junit-gate: --non-gating names no flow tagged %s: %s" % (tag, " ".join(unknown)))
    got = results(report)
    if got is None:
        print("junit-gate: %s missing or unreadable: every flow counts as failed" % report)
        got = {}
    ok = True
    for name in expected:
        result = got.get(name, "MISSING")
        kind = "non-gating" if name in non_gating else "gating"
        print("%s: %s (%s)" % (name, result, kind))
        if kind == "gating" and result != "PASS":
            ok = False
    if not expected:
        print("junit-gate: no flows tagged %s" % tag)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
