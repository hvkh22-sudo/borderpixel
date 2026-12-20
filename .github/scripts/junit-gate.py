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
import re
import sys
import xml.etree.ElementTree as ET


def config_list(flows_dir, key):
    """The `  - item` list under top-level KEY in FLOWS_DIR/config.yaml ([] when absent)."""
    items, inside = [], False
    try:
        with open(os.path.join(flows_dir, "config.yaml"), encoding="utf-8") as f:
            for line in f:
                if line.startswith(key + ":"):
                    inside = True
                elif inside and line.startswith("  - "):
                    items.append(line[4:].strip().strip("\"'"))
                elif inside and line.strip() and not line.startswith(" "):
                    inside = False
    except OSError:
        pass
    return items


def list_item(line):
    """The value of a YAML block-list item line (`- new`, at any indentation), or None for any other line.
    A quoted value loses its quotes; an unquoted one loses an inline ` # comment`, as YAML (and Maestro)
    reads them: `  - new  # note` and `  - "new"` are both the tag `new`."""
    item = line.strip()
    if item != "-" and not item.startswith(("- ", "-\t")):
        return None
    value = item[1:].strip()
    if value[:1] in ("'", '"'):
        end = value.find(value[0], 1)
        if end > 0:
            return value[1:end]
    return re.split(r"\s#", " " + value, maxsplit=1)[0].strip()


def flow_tags(path):
    """The tags listed in a flow's header (before the first `---`)."""
    tags, in_tags = [], False
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip() == "---":
                break
            if line.startswith("tags:"):
                in_tags = True
                continue
            if not in_tags or not line.strip() or line.lstrip().startswith("#"):
                continue
            item = list_item(line)
            if item is not None:
                if item:
                    tags.append(item)
            elif not line[0].isspace():
                in_tags = False
    return tags


def tagged_flows(flows_dir, tag):
    """Flow names (file stems) that a `--include-tags TAG` run of the workspace runs: files matching
    config.yaml's `flows:` globs whose header lists TAG and none of config.yaml's `excludeTags`
    (Maestro adds those to every run, so such a flow would never run and only read MISSING)."""
    globs = config_list(flows_dir, "flows") or ["*.yaml"]
    excluded = set(config_list(flows_dir, "excludeTags"))
    names = []
    for entry in sorted(os.listdir(flows_dir)):
        if not entry.endswith(".yaml") or entry == "config.yaml":
            continue
        if not any(fnmatch.fnmatch(entry, g) for g in globs):
            continue
        tags = flow_tags(os.path.join(flows_dir, entry))
        if tag in tags and not excluded.intersection(tags):
            names.append(entry[:-5])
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
        # PASS only for a clean testcase with a passing status (Maestro writes SUCCESS or WARNING, or none):
        # a CANCELED, STOPPED or any other status, or a failure/error/skipped element, is a FAIL.
        bad_child = any(case.find(t) is not None for t in ("failure", "error", "skipped"))
        status_ok = (case.get("status") or "").upper() in {"", "SUCCESS", "WARNING"}
        out[name] = "PASS" if status_ok and not bad_child else "FAIL"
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
