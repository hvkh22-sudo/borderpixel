#!/usr/bin/env python3
"""B63: per-flow e2e results table for the job summary, plus warnings for missing screenshots.

Reads the JUnit files Maestro writes with `--format junit --output <file>`, the B45 gate files
(e2e*/gates/<name>, 0 = pass) and screenshot folders, and writes Markdown tables to
$GITHUB_STEP_SUMMARY (and the same text to the log). REPORT ONLY: it never changes a job's result
and always exits 0; the e2e scripts decide the exit code as before.

Arguments (each may repeat):
  --platform NAME                 column value, e.g. Android or iOS
  --junit RUN:GATING:FILE         a Maestro JUnit file; RUN names the step (core, camera, new, ...),
                                  GATING is gating or non-gating. When FILE.retry.xml exists (written by
                                  a retry), its result is shown instead, marked "on retry".
  --gates DIR --gate-names "a b"  the B45 gate files and the names the script expects (missing = DID NOT RUN)
  --results RUN:GATING:FILE       lines "<flow>: PASS|FAIL ..." written by a script (e.g. iPad flow 20)
  --shots LABEL:DIR:EXPECTED      a screenshot folder that should hold EXPECTED .png files (failure
                                  screenshots not counted); EXPECTED is a number or a flow file whose
                                  takeScreenshot steps are counted. Fewer files print ::warning::.
Usage: e2e-summary.py --self-test
"""
import os
import shutil
import sys
import tempfile
import xml.etree.ElementTree as ET

FAIL_STATUSES = {"ERROR", "FAILURE", "FAILED"}


def junit_cases(path):
    """[(flow, result, detail)] from a Maestro JUnit file."""
    root = ET.parse(path).getroot()
    out = []
    for case in root.iter("testcase"):
        name = case.get("name") or case.get("id") or "?"
        failure = case.find("failure")
        if failure is None:
            failure = case.find("error")
        status = (case.get("status") or "").upper()
        if failure is not None or status in FAIL_STATUSES:
            msg = (failure.get("message") or failure.text or "") if failure is not None else status
            out.append((name, "FAIL", " ".join(msg.split())[:120]))
        elif case.find("skipped") is not None:
            out.append((name, "SKIPPED", ""))
        else:
            out.append((name, "PASS", ""))
    return out


def flow_rows(platform, run, gating, path):
    retry = path[:-4] + ".retry.xml" if path.endswith(".xml") else path + ".retry"
    if not os.path.isfile(path) and not os.path.isfile(retry):
        return [("(no report)", platform, run, "NO REPORT", gating, "%s was not written: the step did not run or Maestro stopped early" % path)]
    try:
        first = junit_cases(path) if os.path.isfile(path) else []
        if os.path.isfile(retry):
            again = junit_cases(retry)
            before = {n: r for n, r, _ in first}
            return [(n, platform, run, ("PASS on retry" if r == "PASS" and before.get(n) == "FAIL" else r + " (retried)"), gating, d) for n, r, d in again]
        return [(n, platform, run, r, gating, d) for n, r, d in first] or [("(empty report)", platform, run, "NO FLOWS", gating, path)]
    except (ET.ParseError, OSError) as e:
        return [("(unreadable report)", platform, run, "UNKNOWN", gating, "%s: %s" % (path, e))]


def result_rows(platform, run, gating, path):
    if not os.path.isfile(path):
        return [("(no results)", platform, run, "NO REPORT", gating, path)]
    rows = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if ":" not in line:
                continue
            name, rest = line.rsplit(":", 1)
            word = rest.strip().split(" ")[0] if rest.strip() else "?"
            rows.append((name.strip(), platform, run, word, gating, rest.strip()))
    return rows


def gate_rows(directory, names):
    rows = []
    for g in names:
        try:
            with open(os.path.join(directory, g), encoding="utf-8") as f:
                v = f.read().strip()
        except OSError:
            v = ""
        rows.append((g, "PASS" if v == "0" else ("DID NOT RUN" if v == "" else "FAIL (%s)" % v)))
    return rows


def expected_shots(spec):
    if spec.isdigit():
        return int(spec)
    with open(spec, encoding="utf-8") as f:
        return sum(1 for line in f if line.strip().startswith("- takeScreenshot:"))


def shot_row(label, directory, spec):
    try:
        want = expected_shots(spec)
    except OSError as e:
        return (label, directory, "?", "?", "could not read %s: %s" % (spec, e)), None
    have = 0
    if os.path.isdir(directory):
        have = sum(1 for f in os.listdir(directory) if f.endswith(".png") and "failure" not in f)
    ok = have >= want
    warn = None if ok else "::warning::%s: %d of %d screenshots in %s (a non-gating step failed or took no screenshots)" % (label, have, want, directory)
    return (label, directory, str(have), str(want), "ok" if ok else "MISSING"), warn


def cell(s):
    return str(s).replace("|", "\\|").replace("\n", " ")


def render(platform, flows, gates, shots):
    lines = ["### e2e results: %s" % platform, ""]
    if flows:
        lines += ["| Flow | Platform | Step | Result | Gating | Detail |", "|---|---|---|---|---|---|"]
        lines += ["| " + " | ".join(cell(c) for c in r) + " |" for r in flows]
        lines.append("")
    if gates:
        lines += ["Promoted groups (B45, gating; read by the e2e script):", "", "| Group | Result |", "|---|---|"]
        lines += ["| %s | %s |" % (cell(g), cell(v)) for g, v in gates]
        lines.append("")
    if shots:
        lines += ["Screenshot checks (report only):", "", "| Set | Folder | Found | Expected | Check |", "|---|---|---|---|---|"]
        lines += ["| " + " | ".join(cell(c) for c in r) + " |" for r in shots]
        lines.append("")
    return "\n".join(lines) + "\n"


def run(argv):
    platform, flows, gates_dir, gate_names, shots, warnings = "?", [], None, [], [], []
    i = 0
    while i < len(argv):
        flag = argv[i]
        val = argv[i + 1] if i + 1 < len(argv) else ""
        i += 2
        if flag == "--platform":
            platform = val
        elif flag in ("--junit", "--results"):
            parts = val.split(":", 2)
            if len(parts) != 3:
                warnings.append("::warning::e2e-summary: bad %s value %r" % (flag, val))
                continue
            fn = flow_rows if flag == "--junit" else result_rows
            flows += fn(platform, parts[0], parts[1], parts[2])
        elif flag == "--gates":
            gates_dir = val
        elif flag == "--gate-names":
            gate_names = val.split()
        elif flag == "--shots":
            parts = val.split(":", 2)
            if len(parts) != 3:
                warnings.append("::warning::e2e-summary: bad --shots value %r" % val)
                continue
            row, warn = shot_row(*parts)
            shots.append(row)
            if warn:
                warnings.append(warn)
        else:
            warnings.append("::warning::e2e-summary: unknown argument %r" % flag)
            i -= 1
    gates = gate_rows(gates_dir, gate_names) if gates_dir else []
    return render(platform, flows, gates, shots), warnings


def self_test():
    d = tempfile.mkdtemp()
    p = lambda *a: os.path.join(d, *a)
    with open(p("core.xml"), "w") as f:
        f.write('<?xml version="1.0"?><testsuites><testsuite name="Test Suite">'
                '<testcase id="01-first-run" name="01-first-run" time="1" status="SUCCESS"/>'
                '<testcase id="02-script-crud" name="02-script-crud" status="ERROR"><failure>Element not found: id home-create</failure></testcase>'
                "</testsuite></testsuites>")
    with open(p("cam.xml"), "w") as f:
        f.write('<testsuites><testsuite><testcase name="03-record-timed"><failure>x</failure></testcase></testsuite></testsuites>')
    with open(p("cam.retry.xml"), "w") as f:
        f.write('<testsuites><testsuite><testcase name="03-record-timed"/></testsuite></testsuites>')
    os.makedirs(p("gates"))
    with open(p("gates", "hebrew-07"), "w") as f:
        f.write("0\n")
    os.makedirs(p("dark"))
    for n in range(3):
        open(p("dark", "screenshot-08-dark-%d.png" % n), "w").close()
    open(p("dark", "screenshot-dark-failure.png"), "w").close()
    with open(p("tour.yaml"), "w") as f:
        f.write("- takeScreenshot: a\n- tapOn: x\n- takeScreenshot: b\n  - takeScreenshot: c\n- takeScreenshot: d\n")
    with open(p("ipad.txt"), "w") as f:
        f.write("iPad flow 20 (portrait): PASS\niPad flow 20 (landscape): FAIL (non-gating)\n")
    text, warns = run(["--platform", "Android", "--junit", "core:gating:" + p("core.xml"), "--junit", "camera:gating:" + p("cam.xml"),
                       "--junit", "new:non-gating:" + p("missing.xml"), "--results", "ipad:non-gating:" + p("ipad.txt"),
                       "--gates", p("gates"), "--gate-names", "hebrew-07 selftest",
                       "--shots", "dark tour:" + p("dark") + ":" + p("tour.yaml"), "--shots", "big:" + p("dark") + ":3"])
    checks = [
        "| 01-first-run | Android | core | PASS | gating |" in text,
        "| 02-script-crud | Android | core | FAIL | gating | Element not found: id home-create |" in text,
        "| 03-record-timed | Android | camera | PASS on retry |" in text,
        "| (no report) | Android | new | NO REPORT | non-gating |" in text,
        "| iPad flow 20 (landscape) | Android | ipad | FAIL |" in text,
        "| hebrew-07 | PASS |" in text and "| selftest | DID NOT RUN |" in text,
        "| 3 | 4 | MISSING |" in text and "| 3 | 3 | ok |" in text,
        len(warns) == 1 and warns[0].startswith("::warning::dark tour: 3 of 4 screenshots"),
    ]
    shutil.rmtree(d, ignore_errors=True)
    print(text)
    print("\n".join(warns))
    bad = [i for i, ok in enumerate(checks) if not ok]
    print("self-test:", "FAIL checks %s" % bad if bad else "ok")
    return 1 if bad else 0


def main(argv):
    if argv[1:] == ["--self-test"]:
        return self_test()
    try:
        text, warnings = run(argv[1:])
    except Exception as e:  # report only: never fail the job
        print("::warning::e2e-summary could not build the results table: %s" % e)
        return 0
    print(text)
    for w in warnings:
        print(w)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        try:
            with open(summary, "a", encoding="utf-8") as f:
                f.write(text)
        except OSError as e:
            print("::warning::e2e-summary could not write the job summary: %s" % e)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
