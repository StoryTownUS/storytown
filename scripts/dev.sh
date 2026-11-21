#!/usr/bin/env bash
# StoryTown — Dev Server Launcher (macOS / Linux)
# -----------------------------------------------------------------
# THE way to spin up the app. Always runs the canonical working
# branch (develop) so no one serves the wrong version by accident.
#
# Run:  bash scripts/dev.sh

set -euo pipefail
WORKING_BRANCH='develop'

# Move to the repo root (this script lives in scripts/)
cd "$(dirname "$0")/.."

echo "StoryTown dev — target working branch: $WORKING_BRANCH"

current="$(git branch --show-current)"
if [[ "$current" == "main" ]]; then
    echo "WARNING: you are on 'main' (production). Switching to '$WORKING_BRANCH'."
fi

if [[ -n "$(git status --porcelain)" && "$current" != "$WORKING_BRANCH" ]]; then
    echo "WARNING: uncommitted changes on '$current'. Commit or stash before switching."
fi

echo "Checking out $WORKING_BRANCH and pulling latest..."
git checkout "$WORKING_BRANCH"
git pull --ff-only origin "$WORKING_BRANCH"

now="$(git branch --show-current)"
if [[ "$now" != "$WORKING_BRANCH" ]]; then
    echo "ERROR: failed to switch to '$WORKING_BRANCH' (still on '$now'). Resolve manually, then re-run." >&2
    exit 1
fi

echo "On '$WORKING_BRANCH' at commit $(git rev-parse --short HEAD). Starting dev server..."
npm run dev
