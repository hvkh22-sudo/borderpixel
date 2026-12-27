#!/bin/sh
# Prints the id of the workflow run that holds the newest NON-EXPIRED artifact called NAME (B57).
# promptly-ci keeps its test builds 7 days (retention-days: 7), so a run id written into a workflow
# stops working a week later. The artifacts API still lists expired artifacts (expired: true), which
# actions/download-artifact cannot fetch, so they are filtered out here.
#
# Usage: pick-artifact-run.sh NAME [EXCLUDE_SHA]
#   NAME         artifact name, e.g. promptly-android-test-apk
#   EXCLUDE_SHA  skip artifacts built from this commit (the upgrade test wants an older build)
# Env: GH_TOKEN and GITHUB_REPOSITORY (both set in GitHub Actions). PICK_BEFORE_RUN (optional): only
#   runs with a smaller id, i.e. started before that run (promptly-ci's upgrade job passes its own id,
#   so a newer push that finished first is never taken as the "older" build). PICK_AFTER_RUN (optional):
#   only runs with a larger id (builds up to that run cannot be used).
# Output: the run id on stdout, and which run and commit it is on stderr. Prints nothing and exits 0
# when there is no such artifact (the caller decides whether that is an error). Exits 1 when the API
# call fails, 2 on a bad argument. Looks at the newest 100 artifacts of that name.
NAME="${1:-}"
EXCLUDE="${2:-}"
case "$NAME" in '' | *[!A-Za-z0-9._-]*) echo "pick-artifact-run: bad artifact name" >&2; exit 2 ;; esac
case "$EXCLUDE" in *[!0-9a-f]*) echo "pick-artifact-run: bad commit sha" >&2; exit 2 ;; esac
BEFORE="${PICK_BEFORE_RUN:-}"
AFTER="${PICK_AFTER_RUN:-}"
case "$BEFORE$AFTER" in *[!0-9]*) echo "pick-artifact-run: PICK_BEFORE_RUN and PICK_AFTER_RUN must be run ids" >&2; exit 2 ;; esac
[ -n "${GITHUB_REPOSITORY:-}" ] || { echo "pick-artifact-run: GITHUB_REPOSITORY is not set" >&2; exit 2; }

LIST=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$NAME&per_page=100" \
  --jq '.artifacts | sort_by(.created_at) | reverse | .[] | select(.expired == false)
        | "\(.workflow_run.id) \(.workflow_run.head_sha) \(.workflow_run.head_branch) \(.created_at)"') \
  || { echo "pick-artifact-run: the artifacts API call failed" >&2; exit 1; }

LINE=$(printf '%s\n' "$LIST" | awk -v x="$EXCLUDE" -v b="$BEFORE" -v a="$AFTER" 'NF >= 2 && (x == "" || $2 != x) && (b == "" || $1 + 0 < b + 0) && (a == "" || $1 + 0 > a + 0) { print; exit }')
if [ -z "$LINE" ]; then
  echo "pick-artifact-run: no non-expired $NAME artifact${EXCLUDE:+ from a commit other than $EXCLUDE}${BEFORE:+, before run $BEFORE}${AFTER:+, after run $AFTER}" >&2
  exit 0
fi
# shellcheck disable=SC2086 # split the line into its four fields on purpose
set -- $LINE
echo "pick-artifact-run: $NAME from run $1 (commit $2, branch $3, created $4)" >&2
echo "$1"
