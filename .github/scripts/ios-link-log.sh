#!/bin/sh
# Prints the iOS simulator log lines about opening URLs and presenting screens since a given time:
# what is needed to tell "iOS never handed the link to the app" from "the app got it and showed
# nothing" when a deep-link flow fails.
# B62 follow-up: flow 14 failed once in its first gating run (acc191c, job 152115840579). The
# 'Open in "Camfident"?' alert was there and its "Open" button was tapped, the alert went away, and
# Home stayed on screen. The end-of-run app log did not cover that moment: its last 80 lines were all
# the XCTest driver's own "(error: (null))" lines, so the driver's lines are dropped here.
# Report only: always exits 0.
# Usage: ios-link-log.sh <udid> <start, "YYYY-MM-DD HH:MM:SS">
UDID=$1
START=$2
echo "--- URL opening and screen presentation in the simulator log since $START"
if ! command -v xcrun >/dev/null 2>&1; then
  echo "(no xcrun: not a macOS runner, nothing to read)"
  exit 0
fi
# --info: React Native's RCTLogWarn ("Sending `url` with no listeners registered.") and some UIKit
# warnings are logged at info level, which log show leaves out by default.
xcrun simctl spawn "$UDID" log show --info --start "$START" --style compact \
  --predicate 'process == "Camfident" OR process == "SpringBoard" OR process == "CoreServicesUIAgent"' 2>/dev/null \
  | grep -v 'com.apple.dt.xctest' \
  | grep -i -E 'camfident://|openURL|open url|opening url|openURLContexts|Attempt to present|already presenting|not in the window hierarchy|presentation is in progress|with no listeners registered|RNScreens' \
  | tail -n 60
exit 0
