#!/usr/bin/env bash
# boot.sh — the rented pod's START COMMAND. No SSH, no human: the pod sets itself up and reports over HTTPS.
#
# Env (set by the runner at rental; secrets come from RunPod secrets, never from a chat or a file):
#   KIT_FILE               the app's way (2026-11-14): the kit tar.gz, already fetched AND sha256-checked by fetch-kit.sh
#   STORYTOWN_KIT          the lab runner's way: base64 tar.gz of the kit in the env; may continue in STORYTOWN_KIT_2.._4
#                          (one env var is capped at 128 KB). One of KIT_FILE / STORYTOWN_KIT must be set.
#   STORYTOWN_GPU_TOKEN    the gate token (>= 32 chars), generated per pod by the runner
#   HF_TOKEN               the user's Hugging Face read token (RunPod secret: {{ RUNPOD_SECRET_hf_token }})
#   GATE_ALLOWED_ORIGINS   browser origins for CORS (e.g. https://storytown.us,http://localhost:3000)
#   MODEL_SET / ALLOW_LTX23 / ADDONS   passed through to setup-pod.sh (defaults: bf16 / yes / all)
#   PROFILE                render (default: ComfyUI + every LTX tool) | train (ltx-trainer + its 4 model files) | both
#
# Order: unpack → start the gate (so progress is visible from the first minute) → setup-pod.sh → LTX package →
# pod-check.sh (incl. the app's LTX recipes) → phase "ready" or "failed". The gate stays in the foreground.
# Progress: GET https://<pod>-8888.proxy.runpod.net/gate/status with the token.
set -uo pipefail
KIT="${BOOT_KIT:-/root/kit}"
STATUS="${BOOT_STATUS:-/root/boot-status.json}"
LOG="${BOOT_LOG:-/root/boot.log}"   # BOOT_* overrides: the boot-order rehearsal (test-boot-order.sh)
exec > >(tee -a "$LOG") 2>&1

export BOOT_STATUS="$STATUS"   # progress.sh (sourced here, by setup-pod.sh and setup-trainer.sh) writes this file
status() {  # status <phase> <ok:true|false> [detail]   (+ free_gb once the install root is picked: FREE_GB)
    _progress phase "$1" "$2" "${3:-}" "${FREE_GB:-}"   # keeps steps/now; a failed phase marks running steps failed
    echo "=== [boot] $1 ok=$2"
}
fail() { status "failed:$1" false "$(tail -n 40 "$LOG")"; echo "boot FAILED at $1 — gate stays up so the runner can read why"; wait "$GATE_PID"; exit 1; }

# 0. inputs — refuse to start half-configured (nothing is installed yet, nothing is billed beyond this minute)
[[ -n "${KIT_FILE:-}" || -n "${STORYTOWN_KIT:-}" ]] || { echo "boot: neither KIT_FILE nor STORYTOWN_KIT is set — refusing to start." >&2; exit 2; }
for v in STORYTOWN_GPU_TOKEN HF_TOKEN; do
    [[ -n "${!v:-}" ]] || { echo "boot: $v is not set — refusing to start." >&2; exit 2; }
done
(( ${#STORYTOWN_GPU_TOKEN} >= 32 )) || { echo "boot: STORYTOWN_GPU_TOKEN shorter than 32 chars — refusing." >&2; exit 2; }

# 0b. Lifetime. The GATE owns it: deletes the pod at MAX_HOURS, extendable (POST /gate/extend), never past
# GATE_HARD_CAP_HOURS (24). This sleep is only the backstop if the gate itself dies: hard cap + 10 min, not extendable.
# RunPod gives each pod RUNPOD_POD_ID and a pod-scoped RUNPOD_API_KEY; runpodctl ships in RunPod images.
# ponytail: self-delete still unverified live — the first pod that reaches its deadline proves it (or not).
if [[ -n "${MAX_HOURS:-}" ]]; then
    ( sleep "$(( ${GATE_HARD_CAP_HOURS:-24} * 3600 + 600 ))"
      runpodctl remove pod "${RUNPOD_POD_ID:-}" 2>/dev/null \
        || curl -s -X DELETE -H "Authorization: Bearer ${RUNPOD_API_KEY:-}" "https://api.runpod.io/v2/pods/${RUNPOD_POD_ID:-}" ) &
fi

# 1. unpack the kit — the app's verified file (fetch-kit.sh checked its sha256), or the lab runner's env parts
# (up to 4: STORYTOWN_KIT, _2, _3, _4 — Linux caps ONE env var at 128 KB, MAX_ARG_STRLEN).
if [[ -n "${KIT_FILE:-}" ]]; then
    mkdir -p "$KIT" && tar xzf "$KIT_FILE" -C "$KIT" || { echo "boot: $KIT_FILE is not a valid kit" >&2; exit 2; }
else
    KIT_B64="${STORYTOWN_KIT}${STORYTOWN_KIT_2:-}${STORYTOWN_KIT_3:-}${STORYTOWN_KIT_4:-}"
    mkdir -p "$KIT" && base64 -d <<<"$KIT_B64" | tar xz -C "$KIT" || { echo "boot: STORYTOWN_KIT is not a valid kit" >&2; exit 2; }
fi
unset STORYTOWN_KIT STORYTOWN_KIT_2 STORYTOWN_KIT_3 STORYTOWN_KIT_4 KIT_B64
cp "$KIT/gpu-pod/pod-lock.txt" "$KIT/gpu-pod/recipe-check.py" "$KIT/gpu-pod/ltx-package.tsv" "$HOME/"
rm -rf "$HOME/recipes" && mkdir -p "$HOME/recipes" && cp -r "$KIT/workflows" "$HOME/recipes/"
rm -f "$STATUS"   # a fresh plan every boot
# shellcheck source=progress.sh
source "$KIT/gpu-pod/progress.sh"

# 2. the gate first (system python + aiohttp; ComfyUI's venv does not exist yet)
status starting true
python3 -m pip install -q aiohttp >/dev/null 2>&1 || python3 -m pip install -q --break-system-packages aiohttp >/dev/null 2>&1
GATE_STATUS_FILE="$STATUS" GATE_BOOT_LOGS="$LOG:$LOG.package" GATE_DOWNLOAD_SIZES="$HOME/ltx-package-dl.tsv.sizes" python3 "$KIT/gpu-pod/gate/gate.py" &
GATE_PID=$!
sleep 2
kill -0 "$GATE_PID" 2>/dev/null || { echo "boot: the gate did not start" >&2; exit 3; }

PROFILE="${PROFILE:-render}"
case "$PROFILE" in render|train|both) ;; *) fail "profile '$PROFILE' (must be render, train or both)";; esac
checks=""
# The step list the app shows (ordered as they start; labels in plain words). Downloads run alongside the installs.
case "$PROFILE" in
    render) _progress plan "comfyui|Getting ComfyUI" "models|Downloading LTX models" "python|Installing Python packages" \
                "addons|Installing add-ons" "finish|Getting DepthCrafter and starting ComfyUI" "check|Checking everything works" ;;
    train)  _progress plan "models|Downloading LTX models" "trainer|Installing the trainer" "check|Checking everything works" ;;
    both)   _progress plan "comfyui|Getting ComfyUI" "models|Downloading LTX models" "python|Installing Python packages" \
                "addons|Installing add-ons" "finish|Getting DepthCrafter and starting ComfyUI" "trainer|Installing the trainer" \
                "check|Checking everything works" ;;
esac

# 2a. SYSTEM RAM (docs.ltx.io/open-source-model/getting-started/system-requirements: recommended 64 GB+ with an A100/H100,
# minimum 32 GB; job maker-recipes 2026-11-14: the pod needs the recommended 64). A container sees the
# host's MemTotal; its real limit is the cgroup's memory.max — the smaller one counts. Printed always; < 64 GB = refuse.
# MEMINFO / CGROUP_MEM: stand-ins for the boot-order test only (CI runners have 16 GB); unset on a real pod.
ram_kb="$(awk '/^MemTotal:/ {print $2}' "${MEMINFO:-/proc/meminfo}")"
if [[ -n "${CGROUP_MEM:-}" ]]; then cg="$(cat "$CGROUP_MEM" 2>/dev/null || echo max)"
else cg="$(cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null || echo max)"; fi
[[ "$cg" =~ ^[0-9]+$ ]] && (( cg / 1024 < ram_kb )) && ram_kb=$(( cg / 1024 ))
RAM_GB=$(( ram_kb / 1000000 ))
echo "=== [boot] system RAM: $RAM_GB GB (LTX needs ≥ 64 GB)"
(( RAM_GB >= 64 )) || fail "ram: this machine has $RAM_GB GB of RAM; LTX needs 64 GB (docs.ltx.io recommended, A100 class) — rent a bigger machine"

# 2b. SPEED (2026-11-12): model downloads need no software — start them NOW, in the background, while the software
# installs. Setup time ≈ the longer of the two instead of their sum. The ComfyUI folder must exist first (the package
# writes into ComfyUI/models), so clone it at setup-pod.sh's own pin; setup-pod.sh then finds it and only checks out.
# The install root by REAL free space (pick-root.sh): /workspace only if it has >= 300 GB free, else the container
# disk; neither → a plain reason on :8888 (failed:disk) BEFORE any download, and the app stops the pod.
# a train pod needs only its 4 model files + trainer + clips + versions, ×2 headroom (TRAIN_NEED_FREE_GB, providers.ts)
[[ "$PROFILE" == train ]] && export NEED_GB="${NEED_GB:-220}"
if [[ -z "${POD_ROOT:-}" ]]; then
    picked="$(bash "$KIT/gpu-pod/pick-root.sh")" || {
        status failed:disk false "$picked"; echo "boot: $picked — gate stays up so the app can read why"; wait "$GATE_PID"; exit 1; }
    POD_ROOT="${picked% *}"; FREE_GB="${picked##* }"
    echo "=== [boot] installing to $POD_ROOT ($FREE_GB GB free)"
fi
export POD_ROOT; mkdir -p "$POD_ROOT"; echo "$POD_ROOT" > "$HOME/.storytown-pod-root"
if [[ "$PROFILE" == train ]]; then
    grep -E '^#|ltx-2\.5-22b-dev-transformer-bf16|gemma4-12b-with-proj-ltx-2\.5-bf16|ltx-2\.5-video-vae-bf16|ltx-2\.5-audio-vae-bf16' \
        "$HOME/ltx-package.tsv" > "$HOME/ltx-package-dl.tsv"
    mkdir -p "$POD_ROOT/ComfyUI/models"
else
    cp "$HOME/ltx-package.tsv" "$HOME/ltx-package-dl.tsv"
    progress_step comfyui running; progress_now "Downloading ComfyUI"
    command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq git >/dev/null; } || fail "git"
    CR="$(sed -n 's/^COMFY_REPO="\(.*\)"/\1/p' "$KIT/gpu-pod/setup-pod.sh")"; CP="$(sed -n 's/^COMFY_PIN="\(.*\)"/\1/p' "$KIT/gpu-pod/setup-pod.sh")"
    [[ -d "$POD_ROOT/ComfyUI/.git" ]] || git clone -q "$CR" "$POD_ROOT/ComfyUI" || fail "clone ComfyUI"
    git -C "$POD_ROOT/ComfyUI" checkout -q "$CP" || fail "ComfyUI pin"
fi
status downloading true
progress_step models running
bash "$KIT/gpu-pod/install-ltx-package.sh" "$HOME/ltx-package-dl.tsv" > "$LOG.package" 2>&1 &
PKG_PID=$!
T_DL=$(date +%s)

if [[ "$PROFILE" != train ]]; then
    # 3. ComfyUI + nodes + Python env (ComfyUI stays on 127.0.0.1:8188; only the gate's 8888 is exposed)
    status setup true
    SKIP_MODELS=yes MODEL_SET="${MODEL_SET:-bf16}" ALLOW_LTX23="${ALLOW_LTX23:-yes}" ADDONS="${ADDONS:-all}" \
        RELIGHT_NODE_REPO="${RELIGHT_NODE_REPO:-https://github.com/eric-venti-seeds/Sphere-Light-Render-ComfyUI.git}" \
        bash "$KIT/gpu-pod/setup-pod.sh" || fail setup
    checks="pod-check.sh"
fi
if [[ "$PROFILE" != render ]]; then
    # 3t. ltx-trainer (Lightricks' install, pinned)
    status trainer true
    progress_step trainer running
    bash "$KIT/gpu-pod/setup-trainer.sh" || fail trainer
    progress_step trainer done
    checks="$checks train-check.sh"
fi

# 4. wait for the background downloads (every official LTX file the profile needs, size-checked)
status package true
progress_now "Waiting for the model downloads to finish"
wait "$PKG_PID"; pkg_rc=$?
cat "$LOG.package"
echo "=== [boot] downloads finished $(( $(date +%s) - T_DL )) s after they started (rc $pkg_rc)"
[[ $pkg_rc == 0 ]] || fail package
progress_step models done
unset HF_TOKEN

# 5. the read-only readiness tables — the ONLY thing allowed to say "ready"
status check true
progress_step check running; progress_now "Checking every tool against the live pod"
out=""; rc=0
for c in $checks; do
    o="$(bash "$KIT/gpu-pod/$c" "$HOME/ltx-package.tsv" 2>&1)" || rc=1
    out="$out$o"$'\n'
done
echo "$out"
[[ $rc == 0 ]] && progress_step check done
if [[ $rc == 0 ]]; then status ready true "profile $PROFILE · $out"; else status "failed:check" false "$out"; fi

wait "$GATE_PID"
