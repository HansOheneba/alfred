#!/usr/bin/env bash
# Tells Vercel and the staging workflow when a change only touches the iPhone
# app, so the website isn't built for nothing (each build is paid for).
#
#   iphone-only.sh <from> <to>   compares two commits
#   iphone-only.sh               works them out from Vercel's own variables
#
# Exits 0 when every changed file belongs to the iPhone app (Vercel reads 0 as
# "skip the build"), and 1 for anything else, including when it can't tell.
#
# None of these files are in the website's build: .vercelignore leaves out apps/
# and tsconfig.json leaves out the tests. Keep the list in step with
# paths-ignore in .github/workflows/deploy-collaborator-merges.yml.
IPHONE='^(apps/|tests/mobile-[^/]*\.test\.ts$|\.github/workflows/(mobile|testflight)\.yml$)'

build() { echo "Building the website: $1"; exit 1; }

compare() {
  local files web
  files=$(git diff --name-only --no-renames "$1" "$2" 2>/dev/null) || build "couldn't compare ${1::7} with ${2::7}."
  [ -n "$files" ] || build "no files changed since ${1::7}."
  web=$(grep -vE "$IPHONE" <<<"$files")
  [ -z "$web" ] || build "$(head -n 1 <<<"$web") changed since ${1::7}."
}

if [ $# -eq 2 ]; then
  from=$1 to=$2
else
  to=$VERCEL_GIT_COMMIT_SHA
  from=$VERCEL_GIT_PREVIOUS_SHA
  [ -n "$to" ] || build "not a Git deployment."

  # Vercel fetches only the last 10 commits, which can miss the ones needed here.
  git fetch --quiet --depth=100 "https://github.com/$VERCEL_GIT_REPO_OWNER/$VERCEL_GIT_REPO_SLUG.git" \
    "$to" ${from:+"$from"} "+refs/heads/main:refs/iphone-only/main" 2>/dev/null || build "couldn't fetch the history."

  if [ "$VERCEL_ENV" = production ]; then
    # Vercel's last Git deployment may be older than what's live, because
    # collaborators' merges are deployed another way. So this merge itself
    # has to be iPhone-only too.
    [ -n "$from" ] || build "nothing to compare with."
    compare "$to^" "$to"
  elif [ -z "$from" ]; then
    # A branch's first push: compare with where it left main.
    from=$(git merge-base refs/iphone-only/main "$to") || build "couldn't find where this branch left main."
  fi
fi

compare "$from" "$to"
echo "Only the iPhone app changed since ${from::7}, so the website doesn't need building."
