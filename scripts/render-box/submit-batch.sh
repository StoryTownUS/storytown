#!/usr/bin/env bash
# Submit a render batch to the 3090 PC. It runs there as a Windows scheduled task,
# so it keeps going when this ssh session ends or the laptop is closed.
#
#   scripts/render-box/submit-batch.sh <batch.json>
#
# Re-submitting the same batch name RESUMES it (jobs already done are skipped).
# Then: batch-status.sh <name>   and   fetch-results.sh <name>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/common.sh"
[[ $# -eq 1 ]] || { sed -n '2,9p' "$0"; exit 2; }

stage="$(mktemp -d /tmp/render-batch.XXXXXX)"
trap 'rm -rf "$stage"' EXIT
name="$(python3 "$here/resolve_batch.py" "$1" "$stage")"
rb_name_ok "$name"
njobs="$(grep -c '"id"' "$stage/batch.json" || true)"

remote_win="$RB_RUNNER_WIN\\batches\\$name"
remote_scp="$RB_RUNNER_SCP/batches/$name"
echo "-> $RB_HOST  $remote_win  ($njobs jobs)"
rb_ssh "if not exist \"$remote_win\\graphs\" mkdir \"$remote_win\\graphs\" & if not exist \"$remote_win\\in\" mkdir \"$remote_win\\in\"" >/dev/null
rb_scp "$here/pc/run_batch.py" "$here/pc/register_task.ps1" "$RB_HOST:$RB_RUNNER_SCP/"
rb_scp "$stage/batch.json" "$RB_HOST:$remote_scp/batch.json"
rb_scp "$stage"/graphs/* "$RB_HOST:$remote_scp/graphs/"
if compgen -G "$stage/in/*" >/dev/null; then rb_scp "$stage"/in/* "$RB_HOST:$remote_scp/in/"; fi

rb_ssh "powershell -NoProfile -ExecutionPolicy Bypass -File \"$RB_RUNNER_WIN\\register_task.ps1\" -Name \"$name\" -BatchJson \"$remote_win\\batch.json\""
echo "check:  scripts/render-box/batch-status.sh $name"
echo "fetch:  scripts/render-box/fetch-results.sh $name"
