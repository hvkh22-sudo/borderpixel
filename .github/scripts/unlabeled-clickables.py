#!/usr/bin/env python3
"""B87: list clickable elements that have no accessibility label, from Maestro view hierarchies.

Input: the JSON that `maestro hierarchy` prints (the same tree Maestro saves per failed step under
screen-hierarchy/step-*.json): nodes with `attributes` (text, accessibilityText, hintText,
resource-id, class, bounds, clickable as strings) and `children`, and on Android a top-level
`clickable` boolean as well. Anything printed before the first `{` (Maestro's own log lines) is skipped.

A clickable node counts as LABELED when it, or a descendant that is not itself clickable, has a
non-empty `text`, `accessibilityText` (Android content-desc, iOS label) or `hintText` (an input's
placeholder): that is what TalkBack reads for a focusable control. A resource-id (React Native
testID) is not a label. Ignored: nodes with an empty area, and nodes whose resource-id names another
package (`com.android.systemui:id/...`), i.e. system UI around the app.

iOS (--ios, B87-ios): Maestro's iOS hierarchy has no `clickable` flag and no element type (Maestro
2.13.0 IOSDriver maps label, title, value, placeholder, identifier, frame and state only), so the
candidates there are LEAF nodes with a resource-id (React Native testID) and an area. On iOS an
accessibility element (a Pressable, a Text) hides its subviews from XCUITest, so a tappable control
shows up as a leaf; a plain container View with a testID keeps its children and is not counted. A leaf
that is not tappable (a Text with a testID) is counted but is labeled by its own text; an empty marker
View with a testID would be flagged (its id is printed, so a person can judge it). A control without a
testID is not seen on iOS. So the iOS total is an approximation, and its line says so and where it
ran: "unlabeled clickables in total: N (simulator, English, report only; iOS: leaf elements with a test
id, an approximation)". A screen whose file cannot be read gets "SCREEN: no result (...)" there.

REPORT ONLY: prints one `::warning::` per unlabeled clickable and a count per screen, and always
exits 0 (also on unreadable input, which it reports as a warning). It never changes a job's result.

Usage: unlabeled-clickables.py [--app-package PKG] [--ios] SCREEN=FILE [SCREEN=FILE ...]
  SCREEN names the screen in the output; FILE holds the `maestro hierarchy` JSON for it.
  --app-package (default com.borderpixel.teleprompter): resource-ids `PKG:id/...` count as the app's own.
  --ios: the iOS candidate rule above (default: Android, the `clickable` flag).
Run on Android CI by .github/scripts/a11y-hierarchy-android.sh and on the iOS Simulator by
.github/scripts/a11y-hierarchy-ios.sh (promptly-ios-stress); tested by
promptly/scripts/__tests__/unlabeledClickables.test.js (Android) and iosStressExtras.test.js (--ios),
on fixtures.
"""
import json
import re
import sys

LABEL_KEYS = ("text", "accessibilityText", "hintText")
BOUNDS_RE = re.compile(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]")


def attrs(node):
    a = node.get("attributes") if isinstance(node, dict) else None
    return a if isinstance(a, dict) else {}


def children(node):
    c = node.get("children") if isinstance(node, dict) else None
    return [x for x in c if isinstance(x, dict)] if isinstance(c, list) else []


def is_clickable(node):
    if node.get("clickable") is True:
        return True
    return str(attrs(node).get("clickable", "")).strip().lower() == "true"


def own_label(node):
    a = attrs(node)
    for k in LABEL_KEYS:
        v = a.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ""


def subtree_label(node):
    """The node's own label, else the first label of a descendant that is not itself clickable."""
    label = own_label(node)
    if label:
        return label
    for c in children(node):
        if is_clickable(c):
            continue  # a nested control is its own focus target: its label is not this node's
        label = subtree_label(c)
        if label:
            return label
    return ""


def has_area(node):
    m = BOUNDS_RE.search(str(attrs(node).get("bounds", "")))
    if not m:
        return True  # no bounds reported (e.g. some iOS nodes): keep the node
    x0, y0, x1, y1 = (int(g) for g in m.groups())
    return x1 > x0 and y1 > y0


def other_package(node, app_package):
    rid = str(attrs(node).get("resource-id", "") or "")
    if ":id/" not in rid:
        return False
    return rid.split(":id/", 1)[0] != app_package


def is_ios_candidate(node):
    """iOS: a leaf with a resource-id (testID); see the module docstring for why."""
    rid = attrs(node).get("resource-id")
    return isinstance(rid, str) and rid.strip() != "" and not children(node)


def scan(root, app_package, ios=False):
    """(clickable nodes counted, [unlabeled nodes]) for one hierarchy."""
    counted, unlabeled, stack = 0, [], [root]
    while stack:
        node = stack.pop()
        stack.extend(reversed(children(node)))
        candidate = is_ios_candidate(node) if ios else is_clickable(node)
        if not candidate or not has_area(node) or other_package(node, app_package):
            continue
        counted += 1
        if not subtree_label(node):
            unlabeled.append(node)
    return counted, unlabeled


def load(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    start = text.find("{")
    if start < 0:
        raise ValueError("no JSON object in the file (%d bytes)" % len(text))
    root, _ = json.JSONDecoder().raw_decode(text[start:])
    if not isinstance(root, dict):
        raise ValueError("the JSON is not a view hierarchy object")
    return root


def describe(node):
    a = attrs(node)
    return "id=%s class=%s bounds=%s" % (
        a.get("resource-id") or "-", a.get("class") or "-", a.get("bounds") or "-")


def main(argv):
    args = argv[1:]
    app_package = "com.borderpixel.teleprompter"
    ios = False
    while args and args[0] in ("--app-package", "--ios"):
        if args[0] == "--ios":
            ios, args = True, args[1:]
        elif len(args) >= 2:
            app_package, args = args[1], args[2:]
        else:
            break
    pairs = [a.split("=", 1) for a in args if "=" in a]
    if not pairs or len(pairs) != len(args):
        print(__doc__)
        return 0
    if ios:
        print("--- unlabeled clickables (B87-ios, report only; candidates: leaf elements with a test id,"
              " since Maestro's iOS hierarchy has no clickable flag)")
    else:
        print("--- unlabeled clickables (B87, report only)")
    tag = "B87-ios" if ios else "B87"
    total = 0
    for screen, path in pairs:
        try:
            counted, unlabeled = scan(load(path), app_package, ios)
        except Exception as e:  # report only: never fail the job
            print("::warning::unlabeled clickables (%s, report only): could not read the hierarchy of %s (%s): %s" % (tag, screen, path, e))
            if ios:
                print("%s: no result (the hierarchy could not be read)" % screen)
            continue
        total += len(unlabeled)
        noun = "candidate(s)" if ios else "clickable element(s)"
        print("%s: %d %s, %d without a label" % (screen, counted, noun, len(unlabeled)))
        for node in unlabeled:
            print("::warning::unlabeled clickable on %s (%s, report only): %s" % (screen, tag, describe(node)))
    if ios:
        print("unlabeled clickables in total: %d (simulator, English, report only; iOS: leaf elements with"
              " a test id, an approximation)" % total)
    else:
        print("unlabeled clickables in total: %d" % total)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
