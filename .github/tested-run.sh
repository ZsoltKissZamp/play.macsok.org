#!/usr/bin/env bash
# Prints the id of the pull request's run (check.yml) that passed on exactly these files, and still has
# the app it built; nothing if there is none. Usage: tested-run.sh <tree>, the git tree of the files.
# Needs GITHUB_REPOSITORY, and gh with the right to read the runs.
set -euo pipefail

artifacts=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=built-$1&per_page=100" --jq '
  .artifacts[]
  | select(.expired | not)
  # Never from a fork: anybody can open a pull request there, with a workflow of their own.
  | select(.workflow_run.head_repository_id == .workflow_run.repository_id)
  | .workflow_run.id')

# The app is stored before the browser tests: the whole run has to have passed.
for id in $artifacts; do
  passed=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id" --jq '
    select(.event == "pull_request" and .conclusion == "success" and .path == ".github/workflows/check.yml") | .id')
  if [ -n "$passed" ]; then
    echo "$passed"
    exit 0
  fi
done
