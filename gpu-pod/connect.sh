#!/usr/bin/env bash
# connect.sh — runs on the LAPTOP. Talks to an ALREADY-RENTED Prime Intellect pod.
# It never creates, starts or terminates a pod (see stop.sh for the terminate command).
#
#   ./connect.sh up     [pod-id]   ONE COMMAND for a fresh pod: setup + package + check, then the tunnel.
#   ./connect.sh check  [pod-id]   READ-ONLY ✅/❌ readiness table (installs nothing). Run before any install.
#   ./connect.sh table  [pod-id]   READ-ONLY: regenerate DEPLOY-files.md (every installed file; never typed by hand)
#   ./connect.sh tunnel [pod-id]   (default) SSH tunnel: laptop localhost:8188 -> pod's ComfyUI.
#                                  Then StoryTown Settings -> Cloud GPU = http://localhost:8188
#   ./connect.sh setup  [pod-id]   setup-pod.sh + the full LTX package + check (HF token from env or ~/.cache/huggingface/token)
#   ./connect.sh package [pod-id]  install/repair only the LTX package files (ltx-package.tsv)
#   STEMS_DIR=<folder> ./connect.sh stems [pod-id]   copy your .wav stems into the pod's ComfyUI/input/stems/
#   ./connect.sh pull   [pod-id]   rsync renders + VRAM logs back to $RESULTS_DIR (default ./pod-results/<date>/)
#
# Generic kit: any StoryTown user, their OWN rented pod. Inputs: the pod id (argument), their own Hugging Face
# token (HF_TOKEN or ~/.cache/huggingface/token), their Prime CLI login + SSH key (PI_KEY).
# Optional env: APP_REPO (a StoryTown checkout; enables the recipe check), RESULTS_DIR, STEMS_DIR, LOCAL_PORT.
#   ./connect.sh shell  [pod-id]   plain SSH shell on the pod
#
# If you have exactly one pod, the id is optional.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=_pod-lib.sh
source "$HERE/_pod-lib.sh"

STEMS_DIR="${STEMS_DIR:-}"
RESULTS_DIR="${RESULTS_DIR:-$PWD/pod-results/$(date +%Y-%m-%d)}"
LOCAL_PORT="${LOCAL_PORT:-8188}"

cmd="${1:-tunnel}"
if [[ $# -gt 0 ]]; then shift; fi
need prime; need jq; need ssh

POD_ID="$(pick_pod_id "${1:-}")"
load_pod_ssh "$POD_ID"
mapfile -t SSH_OPTS < <(ssh_opts)
[[ -f "$PI_KEY" ]] || die "SSH key $PI_KEY not found. Set PI_KEY=/path/to/key or run 'prime config set-ssh-key-path'."
echo "Pod $POD_ID -> $POD_USER_HOST port $POD_SSH_PORT"

run_on_pod() { ssh "${SSH_OPTS[@]}" "$POD_USER_HOST" "$@"; }

# rsync uses -e "ssh ..." so it gets the same key / known_hosts / port.
rsync_ssh() { printf 'ssh %s' "$(printf '%q ' "${SSH_OPTS[@]}")"; }

# Where setup-pod.sh put things (it writes the path to ~/.storytown-pod-root on the pod).
pod_root() {
    local r
    r="$(run_on_pod 'cat ~/.storytown-pod-root 2>/dev/null' || true)"
    [[ -n "$r" ]] || die "The pod has not been set up yet. Run: ./connect.sh setup"
    echo "$r"
}

case "$cmd" in
tunnel)
    if (ss -ltn 2>/dev/null || true) | grep -q ":$LOCAL_PORT "; then
        die "Something on this laptop already listens on port $LOCAL_PORT (local ComfyUI?). Stop it or use LOCAL_PORT=8189 ./connect.sh"
    fi
    echo "Tunnel: http://localhost:$LOCAL_PORT  ->  pod 127.0.0.1:8188"
    echo "In StoryTown (npm run dev on localhost:3000): Settings -> Cloud GPU = http://localhost:$LOCAL_PORT"
    echo "Leave this window open. Ctrl+C closes the tunnel (the pod keeps running and billing — use ./stop.sh)."
    exec ssh "${SSH_OPTS[@]}" -N -o ExitOnForwardFailure=yes \
        -L "127.0.0.1:$LOCAL_PORT:127.0.0.1:8188" "$POD_USER_HOST"
    ;;
setup)
    # Token: $HF_TOKEN, else the saved file ~/.cache/huggingface/token (0600, made once; never printed).
    if [[ -z "${HF_TOKEN:-}" && -s "$HOME/.cache/huggingface/token" ]]; then HF_TOKEN="$(<"$HOME/.cache/huggingface/token")"; fi
    [[ -n "${HF_TOKEN:-}" ]] || die "No Hugging Face token: save one to ~/.cache/huggingface/token (see README) or export HF_TOKEN."
    scp -q -i "$PI_KEY" -P "$POD_SSH_PORT" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
        -o UserKnownHostsFile="$PI_KNOWN_HOSTS" "$HERE/setup-pod.sh" "$HERE/pod-lock.txt" "$POD_USER_HOST:"
    run_on_pod "mkdir -p ~/patches"   # setup-pod.sh applies the STG fix from patches/ next to it (fails loudly without)
    scp -q -i "$PI_KEY" -P "$POD_SSH_PORT" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
        -o UserKnownHostsFile="$PI_KNOWN_HOSTS" "$HERE/patches/ltxvideo-stg-attention-container.patch" "$POD_USER_HOST:patches/"
    # The token travels over stdin, so it never appears in a command line or a file on the pod.
    # Pass MODEL_SET / ALLOW_LTX23 / RELIGHT_NODE_REPO through. ALLOW_LTX23 defaults ON: LTX-2.3 is on by default on the
    # RENTED GPU on 2026-10-18 (Relight / Foley / Dub-It exist only for 2.3). The 3090 stays 2.5-only.
    remote_env="MODEL_SET=$(printf '%q' "${MODEL_SET:-bf16}") ALLOW_LTX23=$(printf '%q' "${ALLOW_LTX23:-yes}") RELIGHT_NODE_REPO=$(printf '%q' "${RELIGHT_NODE_REPO:-https://github.com/eric-venti-seeds/Sphere-Light-Render-ComfyUI.git}")"
    # pipefail: if setup-pod.sh fails, stop here instead of letting `tee` hide the failure.
    printf '%s\n' "$HF_TOKEN" | run_on_pod "set -o pipefail; IFS= read -r HF_TOKEN; export HF_TOKEN; $remote_env bash ~/setup-pod.sh 2>&1 | tee ~/setup-pod.log"
    # Then the FULL LTX package (every official Lightricks file in ltx-package.tsv, size-checked, 4 at a time).
    # A missing file (usually an HF "Agree and access" click) must not stop the readiness table below.
    "$0" package "$POD_ID" || echo "WARNING: the LTX package is not complete; see the check below."
    "$0" check "$POD_ID"
    ;;
up)
    # THE one command for a freshly rented pod: install everything, print the readiness table, open the tunnel.
    "$0" setup "$POD_ID" || echo "WARNING: not everything is ready (table above). Opening the tunnel anyway."
    exec "$0" tunnel "$POD_ID"
    ;;
check)
    # READ-ONLY: what is installed and running. Never installs anything. Run this before any install step.
    scp -q -i "$PI_KEY" -P "$POD_SSH_PORT" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
        -o UserKnownHostsFile="$PI_KNOWN_HOSTS" "$HERE/pod-check.sh" "$HERE/ltx-package.tsv" "$HERE/recipe-check.py" "$HERE/pod-lock.txt" "$POD_USER_HOST:"
    # The app's recipes (workflows/*) from the StoryTown repo's origin/main -> pod ~/recipes, so the check can
    # prove each GPU recipe's nodes + model files exist (catches value_not_in_list before a render does).
    APP_REPO="${APP_REPO:-$HOME/GitHub/story-town}"
    if [[ -d "$APP_REPO/.git" ]]; then
        git -C "$APP_REPO" fetch -q origin main 2>/dev/null || echo "note: could not fetch $APP_REPO; using the last-fetched origin/main"
        git -C "$APP_REPO" archive origin/main workflows | run_on_pod "rm -rf ~/recipes && mkdir -p ~/recipes && tar -x -C ~/recipes"
    else
        echo "note: no app repo at $APP_REPO (set APP_REPO=...) — the recipe check is skipped"
    fi
    run_on_pod "bash ~/pod-check.sh"
    ;;
table)
    # READ-ONLY: regenerate DEPLOY.md's file table from ltx-package.tsv + the app's recipes + the pod's real sizes.
    APP_REPO="${APP_REPO:-$HOME/GitHub/story-town}"
    T="$(mktemp -d)"
    git -C "$APP_REPO" fetch -q origin main 2>/dev/null || true
    git -C "$APP_REPO" archive origin/main workflows | tar -x -C "$T"
    run_on_pod 'cd "$(cat ~/.storytown-pod-root)/ComfyUI/models" && find -L . -type f -size +1M -printf "%s\t%P\n";
                cd ../custom_nodes/comfyui_controlnet_aux/ckpts 2>/dev/null && find -L . -type f -size +1M -printf "%s\t../custom_nodes/comfyui_controlnet_aux/ckpts/%P\n"' > "$T/sizes.tsv"
    run_on_pod 'cd "$(cat ~/.storytown-pod-root)/ComfyUI/models" && find . -type l -printf "%P\t%l\n"' > "$T/links.tsv"
    python3 "$HERE/gen-file-table.py" "$T/workflows" "$T/sizes.tsv" "$T/links.tsv" > "$HERE/DEPLOY-files.md"
    rm -rf "$T"
    echo "Wrote $HERE/DEPLOY-files.md ($(grep -c '^| [0-9]' "$HERE/DEPLOY-files.md") rows). DEPLOY.md §3 links to it."
    ;;
package)
    # Re-runnable: installs/repairs the whole LTX package and prints a present/missing check.
    if [[ -z "${HF_TOKEN:-}" && -s "$HOME/.cache/huggingface/token" ]]; then HF_TOKEN="$(<"$HOME/.cache/huggingface/token")"; fi
    [[ -n "${HF_TOKEN:-}" ]] || die "No Hugging Face token (~/.cache/huggingface/token)."
    "$HERE/check-hf-access.sh" || echo "WARNING: some pages still need 'Agree and access' (list above) — those files will be MISSING."
    scp -q -i "$PI_KEY" -P "$POD_SSH_PORT" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
        -o UserKnownHostsFile="$PI_KNOWN_HOSTS" "$HERE/ltx-package.tsv" "$HERE/install-ltx-package.sh" "$POD_USER_HOST:"
    printf '%s\n' "$HF_TOKEN" | run_on_pod "IFS= read -r HF_TOKEN; export HF_TOKEN; bash ~/install-ltx-package.sh 2>&1 | tee ~/ltx-package.log"
    ;;
stems)
    need rsync
    [[ -n "$STEMS_DIR" ]] || die "Set your stems folder: STEMS_DIR=/path/to/stems ./connect.sh stems"
    [[ -d "$STEMS_DIR" ]] || die "Stems folder not found: $STEMS_DIR"
    root="$(pod_root)"
    # Skip the macOS "._" junk files; copy only the .wav stems.
    rsync -av --progress -e "$(rsync_ssh)" --exclude '._*' --include '*.wav' --exclude '*' \
        "$STEMS_DIR/" "$POD_USER_HOST:$root/ComfyUI/input/stems/"
    ;;
pull)
    need rsync
    root="$(pod_root)"
    mkdir -p "$RESULTS_DIR"
    rsync -av --progress -e "$(rsync_ssh)" "$POD_USER_HOST:$root/ComfyUI/output/" "$RESULTS_DIR/"
    rsync -av -e "$(rsync_ssh)" "$POD_USER_HOST:$root/logs/" "$RESULTS_DIR/_logs/"
    echo "Results are in $RESULTS_DIR"
    ;;
shell)
    exec ssh "${SSH_OPTS[@]}" "$POD_USER_HOST"
    ;;
*)
    die "Unknown command '$cmd'. Use: up | setup | package | check | tunnel | stems | pull | shell"
    ;;
esac
