# StoryTown — Dev Server Launcher (Windows)
# -----------------------------------------------------------------
# THE way to spin up the app. Always runs the canonical working
# branch (develop) so no one serves the wrong version by accident.
#
# Run:  powershell -ExecutionPolicy Bypass -File scripts/dev.ps1

$ErrorActionPreference = 'Stop'
$WORKING_BRANCH = 'develop'

function Info($m) { Write-Host $m -ForegroundColor Cyan }

# Move to the repo root (this script lives in scripts/)
Set-Location (Split-Path $PSScriptRoot -Parent)

Info "StoryTown dev — target working branch: $WORKING_BRANCH"

# Guard: refuse to run on main (production).
$current = (git branch --show-current).Trim()
if ($current -eq 'main') {
    Write-Warning "You are on 'main' (production). Switching to '$WORKING_BRANCH'."
}

# Warn (don't clobber) if there are uncommitted changes on the current branch.
$dirty = (git status --porcelain)
if ($dirty -and $current -ne $WORKING_BRANCH) {
    Write-Warning "Uncommitted changes on '$current'. Commit or stash before switching, or they may block the checkout."
}

Info "Checking out $WORKING_BRANCH and pulling latest..."
git checkout $WORKING_BRANCH
git pull --ff-only origin $WORKING_BRANCH

$now = (git branch --show-current).Trim()
if ($now -ne $WORKING_BRANCH) {
    Write-Error "Failed to switch to '$WORKING_BRANCH' (still on '$now'). Resolve manually, then re-run."
    exit 1
}

Info "On '$WORKING_BRANCH' at commit $((git rev-parse --short HEAD)). Starting dev server..."
npm run dev
