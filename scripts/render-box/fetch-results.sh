#!/usr/bin/env bash
# Pull a batch's results from the PC into the laptop media folder:
#   scripts/render-box/fetch-results.sh <name> [dest]
#   default dest: $HOME/StoryTown/render-tests/<name>/
# Copies out/ (renders), <name>.progress.jsonl, <name>.log, batch.json.
# Safe to run while the batch is still going (you get what is finished so far).
# The PC copy is a cache, not durable storage.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/common.sh"
[[ $# -ge 1 ]] || { sed -n '2,7p' "$0"; exit 2; }
name="$1"; rb_name_ok "$name"
dest="${2:-$RB_RESULTS/$name}"
mkdir -p "$dest"
src="$RB_RUNNER_SCP/batches/$name"
rb_scp "$RB_HOST:$src/batch.json" "$RB_HOST:$src/$name.progress.jsonl" "$RB_HOST:$src/$name.log" "$dest/"
if rb_ssh "if exist \"$RB_RUNNER_WIN\\batches\\$name\\out\" (echo yes) else (echo no)" | grep -q yes; then
  rb_scp -r "$RB_HOST:$src/out" "$dest/"
fi
echo "-> $dest"
find "$dest" -type f | sort | sed "s|^$dest/|   |"
