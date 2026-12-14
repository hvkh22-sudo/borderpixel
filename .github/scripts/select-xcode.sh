#!/bin/bash
# B65: select one exact Xcode, never "the newest installed" (that can be a beta, and it changes when
# GitHub updates the runner image). Usage: select-xcode.sh [VERSION]   (default: $XCODE_VERSION)
# VERSION is the number in /Applications/Xcode_<VERSION>.app, e.g. 26.6. Fails with a clear error
# that lists the installed Xcodes when it is missing; to move to another Xcode, change XCODE_VERSION
# in the workflow on purpose (and IOS_SIM_RUNTIME if the simulator runtime changes with it).
#
# Fail-loud is the default and stays so for promptly-ci and promptly-store-screenshots. Opt-in
# fallback, for report-only workflows: XCODE_FALLBACK=<major> (e.g. 26) makes a missing pinned
# version fall back to the newest installed non-beta <major>.x (a name of plain numbers only, e.g.
# Xcode_26.5.app; never Xcode_26.6_beta.app or a release candidate, and the build version must not be
# a beta build such as 17F5038g), with a ::warning:: in the log and the job summary.
# XCODE_APPS_DIR (default /Applications) exists only for the Jest test of this script.
set -u
APPS=${XCODE_APPS_DIR:-/Applications}
WANT=${1:-${XCODE_VERSION:-}}
FALLBACK=${XCODE_FALLBACK:-}
[ -n "$WANT" ] || { echo "::error::select-xcode.sh: no Xcode version given (argument or XCODE_VERSION)"; exit 1; }
case "$WANT" in *[!0-9.]*) echo "::error::select-xcode.sh: '$WANT' is not a plain version number (betas are not allowed)"; exit 1 ;; esac
case "$FALLBACK" in *[!0-9]*) echo "::error::select-xcode.sh: XCODE_FALLBACK='$FALLBACK' is not a major version number such as 26"; exit 1 ;; esac
XC=$APPS/Xcode_${WANT}.app
FELL_BACK=""
if [ ! -d "$XC" ]; then
  INSTALLED=""
  for a in "$APPS"/Xcode_*.app; do [ -e "$a" ] && INSTALLED="$INSTALLED ${a#"$APPS"/}"; done
  INSTALLED=${INSTALLED# }
  MISSING="Xcode $WANT ($XC) is not installed on this runner image (${ImageOS:-?} ${ImageVersion:-?}). Installed: ${INSTALLED:-none}."
  if [ -z "$FALLBACK" ]; then
    echo "::error::$MISSING Choose one on purpose and update XCODE_VERSION in the workflow."
    exit 1
  fi
  # Newest <major>.<minor>[.<patch>] by numeric comparison; anything else in the name (beta, RC) is skipped.
  # The case pattern keeps its optional leading "(": macOS bash 3.2 ends $( ... ) at the first
  # unbalanced ")", so a bare "pattern)" here is a syntax error there (scripts/__tests__/shellBash32.test.js).
  PICK=$(for a in "$APPS"/Xcode_"$FALLBACK".*.app; do
      [ -d "$a" ] || continue
      v=${a#"$APPS"/Xcode_}; v=${v%.app}
      case "$v" in (*[!0-9.]* | *..* | *.) continue ;; esac
      echo "$v"
    done | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)
  if [ -z "$PICK" ]; then
    echo "::error::$MISSING XCODE_FALLBACK=$FALLBACK found no non-beta Xcode $FALLBACK.x either."
    exit 1
  fi
  echo "::warning::$MISSING Falling back to Xcode $PICK, the newest non-beta $FALLBACK.x (XCODE_FALLBACK=$FALLBACK). Update XCODE_VERSION in the workflow on purpose."
  FELL_BACK=$WANT
  WANT=$PICK
  XC=$APPS/Xcode_${WANT}.app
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
# Apple's beta and release-candidate builds end in a lowercase letter (17F5038g); releases do not (17F113).
if [ -n "$FELL_BACK" ]; then
  case "$BUILD" in *[a-z]) echo "::error::fallback $XC is a beta build ($BUILD); not using it"; exit 1 ;; esac
  echo "Pinned Xcode: $FELL_BACK missing; using fallback $WANT (build ${BUILD:-?}) from $XC"
else
  echo "Pinned Xcode: $WANT (build ${BUILD:-?}) from $XC"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  if [ -n "$FELL_BACK" ]; then
    echo "- Xcode: **fallback** $WANT (build ${BUILD:-?}); pinned $FELL_BACK is not on runner image ${ImageOS:-?} ${ImageVersion:-?}" >> "$GITHUB_STEP_SUMMARY"
  else
    echo "- Xcode: $WANT (build ${BUILD:-?}), runner image ${ImageOS:-?} ${ImageVersion:-?}" >> "$GITHUB_STEP_SUMMARY"
  fi
fi
exit 0
