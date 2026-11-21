#!/usr/bin/env bash
# What is the PC doing with a batch?   scripts/render-box/batch-status.sh <name> [--log]
#   Per-job status (done / FAILED + ComfyUI error / pending), what is rendering now,
#   and whether the scheduled task is still alive. --log also prints the last log lines.
#   With no name: lists every batch on the PC and the batch tasks still registered.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/common.sh"

if [[ $# -eq 0 ]]; then
  rb_ssh "dir /b \"$RB_RUNNER_WIN\\batches\" & schtasks /Query /FO LIST | findstr /C:\"StoryTown batch\"" || true
  exit 0
fi
name="$1"; rb_name_ok "$name"
d="$RB_RUNNER_WIN\\batches\\$name"
status="$(rb_ssh "\"$RB_PY_WIN\" \"$RB_RUNNER_WIN\\run_batch.py\" --status \"$d\\batch.json\"" | tr -d '\r')"
echo "$status"
task_state="$(rb_ssh "schtasks /Query /TN \"StoryTown batch $name\" /FO LIST 2>nul | findstr /B Status:" | tr -d '\r' || true)"
echo "scheduled task: ${task_state:-none (finished and deleted itself, or never started)}"
# Fallback: the runner deletes its own task; if a finished batch's task is still registered, remove it.
if [[ -n "$task_state" && "$task_state" != *Running* ]] && grep -q '^now: .*"phase": "finished"' <<<"$status"; then
  rb_ssh "schtasks /Delete /TN \"StoryTown batch $name\" /F" >/dev/null && echo "  (batch finished -> leftover task removed)"
fi
if [[ "${2:-}" == "--log" ]]; then
  rb_ssh "powershell -NoProfile -Command \"Get-Content -Tail 20 '$d\\$name.log'\""
fi
