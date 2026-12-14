#!/bin/bash
# B65: select one exact Xcode, never "the newest installed" (that can be a beta, and it changes when
# GitHub updates the runner image). Usage: select-xcode.sh [VERSION]   (default: $XCODE_VERSION)
# VERSION is the number in /Applications/Xcode_<VERSION>.app, e.g. 26.6. Fails with a clear error
# that lists the installed Xcodes when it is missing; to move to another Xcode, change XCODE_VERSION
# in the workflow on purpose (and IOS_SIM_RUNTIME if the simulator runtime changes with it).
set -u
WANT=${1:-${XCODE_VERSION:-}}
[ -n "$WANT" ] || { echo "::error::select-xcode.sh: no Xcode version given (argument or XCODE_VERSION)"; exit 1; }
case "$WANT" in *[!0-9.]*) echo "::error::select-xcode.sh: '$WANT' is not a plain version number (betas are not allowed)"; exit 1 ;; esac
XC=/Applications/Xcode_${WANT}.app
if [ ! -d "$XC" ]; then
  INSTALLED=""
  for a in /Applications/Xcode_*.app; do [ -e "$a" ] && INSTALLED="$INSTALLED ${a#/Applications/}"; done
  INSTALLED=${INSTALLED# }
  echo "::error::Xcode $WANT ($XC) is not installed on this runner image (${ImageOS:-?} ${ImageVersion:-?}). Installed: ${INSTALLED:-none}. Choose one on purpose and update XCODE_VERSION in the workflow."
  exit 1
fi
sudo xcode-select -s "$XC" || { echo "::error::xcode-select -s $XC failed"; exit 1; }
VERSION_TEXT=$(xcodebuild -version) || { echo "::error::xcodebuild -version failed after selecting $XC"; exit 1; }
echo "$VERSION_TEXT"
# The app bundle name could be a symlink to another version; check what actually runs.
FIRST=$(printf '%s\n' "$VERSION_TEXT" | head -n 1)
if [ "$FIRST" != "Xcode $WANT" ]; then
  echo "::error::$XC reports '$FIRST', not 'Xcode $WANT'"
  exit 1
fi
BUILD=$(printf '%s\n' "$VERSION_TEXT" | sed -n 's/^Build version //p')
echo "Pinned Xcode: $WANT (build ${BUILD:-?}) from $XC"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "- Xcode: $WANT (build ${BUILD:-?}), runner image ${ImageOS:-?} ${ImageVersion:-?}" >> "$GITHUB_STEP_SUMMARY"
fi
exit 0
