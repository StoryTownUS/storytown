#!/usr/bin/env bash
# setup-pod.sh — runs ON THE RENTED POD (not on the laptop).
#
# It installs a pinned ComfyUI + the LTX-2.5 nodes, downloads the LTX-2.5 model files,
# writes a start script, and starts ComfyUI listening on 127.0.0.1:8188 ONLY
# (reach it from the laptop with `./connect.sh tunnel`; never open it to the internet).
#
# Normal way to run it (from the laptop, so the token never sits in a file or the pod's process list):
#     export HF_TOKEN=hf_xxx          # your Hugging Face token, after "Agree and access" on the LTX pages
#     ./connect.sh setup
#
# Options (environment variables):
#     HF_TOKEN       required. Read from the environment, never written to disk by this script.
#     MODEL_SET      "bf16" (default, best quality, ~90 GB) | "int8" (smaller/faster, ~45 GB) | "both"
#     ALLOW_LTX23    "yes" (connect.sh default) installs the LTX-2.3 files; empty skips them. Was gated on an OK to
#                    test LTX-2.3 on the pod (Relight / Foley / Dub-It). Default: no 2.3 files at all.
#     ADDONS         "all" (default: every LTX tool add-on, ~19 GB) | "none"
#     RELIGHT_NODE_REPO  git URL of Sphere-Light-Render-ComfyUI (owner not confirmed; only used with ALLOW_LTX23)
#     POD_ROOT       where everything goes. Default: /workspace/storytown if /workspace exists
#                    (a persistent disk), else /root/storytown.
#
# Safe to re-run: finished steps are skipped.
set -euo pipefail

# ---------- settings ----------
MODEL_SET="${MODEL_SET:-bf16}"
ALLOW_LTX23="${ALLOW_LTX23:-}"
if [[ -z "${POD_ROOT:-}" ]]; then
    if [[ -d /workspace && -w /workspace ]]; then POD_ROOT=/workspace/storytown; else POD_ROOT=/root/storytown; fi
fi
COMFY="$POD_ROOT/ComfyUI"
VENV="$POD_ROOT/venv"
LOGS="$POD_ROOT/logs"

# Pinned versions (checked 2026-10-16). Change these on purpose, not by accident.
COMFY_REPO="https://github.com/comfyanonymous/ComfyUI.git"
COMFY_PIN="fc04da91b2ab12f99e4716371a7e4f98ac982597"
TORCH_INDEX="https://download.pytorch.org/whl/cu128"   # CUDA 12.8 wheels; needs NVIDIA driver >= 570
TORCH_VERSION="2.11.0"
# name | git url | commit
CUSTOM_NODES=(
    "ComfyUI-Manager|https://github.com/Comfy-Org/ComfyUI-Manager.git|4d3bed4b"
    "ComfyUI-LTXVideo|https://github.com/Lightricks/ComfyUI-LTXVideo.git|44c8a36b"
    "ComfyUI-VideoHelperSuite|https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git|4d907bee"
    "comfyui_controlnet_aux|https://github.com/Fannovel16/comfyui_controlnet_aux.git|a587a4c1"
    "ComfyUI-Video-Depth-Anything|https://github.com/yuvraj108c/ComfyUI-Video-Depth-Anything.git|a0db08e6"
    # Added 2026-10-18 (renderdev). KJNodes + essentials = the pins running on the first live pod (recipes 2 -> 7).
    "ComfyUI-KJNodes|https://github.com/kijai/ComfyUI-KJNodes.git|17195fcf"
    "ComfyUI_essentials|https://github.com/cubiq/ComfyUI_essentials.git|9d9f4bed"
    # ComfyMath (CM_FloatToInt) + DepthCrafter: needed by the motion-track / union-control / reimagine-combined recipes.
    # Pinned to their GitHub HEAD on 2026-10-18; installed + loaded on pod #1 the same day (recipes 7 -> 10).
    "ComfyMath|https://github.com/evanspearman/ComfyMath.git|c0117722"
    "ComfyUI-DepthCrafter-Nodes|https://github.com/akatz-ai/ComfyUI-DepthCrafter-Nodes.git|f469414d"
)
TEMPLATES_REPO="https://github.com/Comfy-Org/workflow_templates.git"
TEMPLATES_PIN="04a508b3"

say()  { echo; echo "=== $*"; }
# Step progress for the app (boot.sh's status file); no-op without BOOT_STATUS or without progress.sh (connect.sh setup).
# shellcheck source=progress.sh
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/progress.sh" 2>/dev/null || { progress_step() { :; }; progress_now() { :; }; }
warn() { echo "WARNING: $*" >&2; }
die()  { echo "ERROR: $*" >&2; exit 1; }

# ---------- 0. checks ----------
[[ -n "${HF_TOKEN:-}" ]] || die "HF_TOKEN is not set. Export it on the laptop and use ./connect.sh setup (the LTX repos are gated)."
export HF_TOKEN
case "$MODEL_SET" in bf16|int8|both) ;; *) die "MODEL_SET must be bf16, int8 or both (got '$MODEL_SET')." ;; esac
[[ "$ALLOW_LTX23" == "yes-alejandro-ok" ]] && ALLOW_LTX23=yes   # legacy value still accepted
if [[ -n "$ALLOW_LTX23" && "$ALLOW_LTX23" != "yes" ]]; then
    die "ALLOW_LTX23 must be empty or exactly 'yes'."
fi
command -v nvidia-smi >/dev/null || die "nvidia-smi not found — is this really a GPU pod?"

say "GPU and driver"
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
DRIVER_MAJOR="$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1 | cut -d. -f1)"
if (( DRIVER_MAJOR < 570 )); then
    warn "Driver $DRIVER_MAJOR is older than 570; cu128 PyTorch may not start. Switching to the cu126 wheel index."
    TORCH_INDEX="https://download.pytorch.org/whl/cu126"
fi
df -h "$(dirname "$POD_ROOT")" | tail -1
# The full install is ~255 GB (2.5 base + dev ~135, 2.3 ~70, add-ons ~19, DepthCrafter ~7.5, venv ~16).
# On the first pod (2026-10-18) /workspace did not hold it all: 66 GB had to be parked on the root disk. Rent with --disk-size 350.
AVAIL_GB="$(df --output=avail -BG "$(dirname "$POD_ROOT")" | tail -1 | tr -dc 0-9)"
if (( AVAIL_GB < 280 )); then
    warn "Only ${AVAIL_GB} GB free under $(dirname "$POD_ROOT"); the full install needs ~255 GB. Expect DISK FULL (rent with --disk-size 350)."
fi

mkdir -p "$POD_ROOT" "$LOGS"
echo "$POD_ROOT" > "$HOME/.storytown-pod-root"   # connect.sh reads this to find the folders

# ---------- 1. system packages ----------
say "System packages (git, ffmpeg, rsync, tmux)"
progress_step comfyui running; progress_now "apt: installing git, ffmpeg, rsync, tmux"
export DEBIAN_FRONTEND=noninteractive
SUDO=""; [[ "$(id -u)" == "0" ]] || SUDO="sudo"
$SUDO apt-get update -qq
$SUDO apt-get install -y -qq git git-lfs ffmpeg rsync tmux curl ca-certificates jq >/dev/null

# ---------- 2. Python 3.12 via uv (the image ships 3.10; LTX asks for 3.12) ----------
say "Python 3.12 virtual environment"
progress_now "Making the Python 3.12 environment"
if ! command -v uv >/dev/null; then
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
fi
[[ -x "$VENV/bin/python" ]] || uv venv --python 3.12 "$VENV"
PY="$VENV/bin/python"
pipi() { uv pip install --python "$PY" "$@"; }

# ---------- 3. ComfyUI + custom nodes, pinned ----------
clone_at() {   # clone_at <dir> <url> <commit>
    local dir="$1" url="$2" pin="$3"
    if [[ ! -d "$dir/.git" ]]; then
        if [[ -d "$dir" ]]; then
            # The model download runs IN PARALLEL and may already have put files here (e.g. the DWPose model in
            # comfyui_controlnet_aux/ckpts) — `git clone` refuses a non-empty folder. Turn it into the repo in place;
            # the downloaded files stay (they are not tracked by the node's repo).
            git -C "$dir" init -q && git -C "$dir" remote add origin "$url" || die "Could not prepare $dir"
        else
            git clone -q "$url" "$dir" || die "Could not clone $url"
        fi
    fi
    git -C "$dir" fetch -q --all || true
    git -C "$dir" checkout -q "$pin" || die "Could not check out $pin in $dir"
    echo "  $(basename "$dir") @ $(git -C "$dir" rev-parse --short HEAD)"
}

say "ComfyUI (pinned)"
progress_now "Checking out ComfyUI at its pinned version"
clone_at "$COMFY" "$COMFY_REPO" "$COMFY_PIN"
progress_step comfyui done; progress_step python running

say "PyTorch $TORCH_VERSION ($TORCH_INDEX)"
progress_now "pip: installing torch $TORCH_VERSION"
pipi "torch==$TORCH_VERSION" torchvision torchaudio --index-url "$TORCH_INDEX"
progress_now "pip: installing ComfyUI's requirements"
pipi -r "$COMFY/requirements.txt"
if [[ -f "$COMFY/manager_requirements.txt" ]]; then pipi -r "$COMFY/manager_requirements.txt"; fi
pipi "huggingface_hub[hf_xet]"
# Custom-node requirements may name "torch" (DepthCrafter does). Hold torch at the pinned build so no node can swap it.
CONSTRAINTS="$POD_ROOT/torch-constraints.txt"
uv pip freeze --python "$PY" | grep -E '^(torch|torchvision|torchaudio)==' > "$CONSTRAINTS" || true

progress_step python done; progress_step addons running
say "Custom nodes (pinned)"
node_i=0
for entry in "${CUSTOM_NODES[@]}"; do
    IFS='|' read -r name url pin <<<"$entry"
    node_i=$((node_i + 1)); progress_now "Installing add-on $node_i of ${#CUSTOM_NODES[@]}: $name"
    clone_at "$COMFY/custom_nodes/$name" "$url" "$pin"
    req="$COMFY/custom_nodes/$name/requirements.txt"
    if [[ -f "$req" ]]; then pipi -r "$req" -c "$CONSTRAINTS"; fi
done

# STG fix (LTX issue #579 / PR #580): the pinned ComfyUI-LTXVideo returns the AttentionTensorContainer unwrapped in
# STG's skipped-attention path, so every STG > 0 recipe (the maker's Dev Two-Stage, foley) crashes on ComfyUI >= 0.40.
# Already fixed in the checkout (pin past 339ecc13, or a re-run) → skip. Else apply the vendored diff, or STOP LOUDLY.
LTXV_STG="$COMFY/custom_nodes/ComfyUI-LTXVideo/stg.py"
STG_PATCH="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/patches/ltxvideo-stg-attention-container.patch"
if grep -qE '_attn_tensor\(v\)|take\(\)' "$LTXV_STG"; then
    echo "  ComfyUI-LTXVideo stg.py already has the STG fix"
else
    [[ -f "$STG_PATCH" ]] || die "STG fix patch missing: $STG_PATCH (the kit/scp must carry gpu-pod/patches/). Without it every STG recipe crashes."
    git -C "$COMFY/custom_nodes/ComfyUI-LTXVideo" apply --check "$STG_PATCH" \
        || die "STG fix patch does NOT apply to ComfyUI-LTXVideo @ $(git -C "$COMFY/custom_nodes/ComfyUI-LTXVideo" rev-parse --short HEAD) — STG recipes would crash. Update gpu-pod/patches/ltxvideo-stg-attention-container.patch."
    git -C "$COMFY/custom_nodes/ComfyUI-LTXVideo" apply "$STG_PATCH" || die "STG fix patch failed to apply"
    grep -q '_attn_tensor(v)' "$LTXV_STG" || die "STG fix patch applied but stg.py does not show it"
    echo "  ComfyUI-LTXVideo + STG fix (LTX PR #580) applied"
fi

if [[ "$ALLOW_LTX23" == "yes" ]]; then
    if [[ -n "${RELIGHT_NODE_REPO:-}" ]]; then
        progress_now "Installing add-on: Sphere-Light-Render-ComfyUI (Relight)"
        clone_at "$COMFY/custom_nodes/Sphere-Light-Render-ComfyUI" "$RELIGHT_NODE_REPO" "cc89da68"
        req="$COMFY/custom_nodes/Sphere-Light-Render-ComfyUI/requirements.txt"
        if [[ -f "$req" ]]; then pipi -r "$req" -c "$CONSTRAINTS"; fi
    else
        warn "RELIGHT_NODE_REPO not set; skipping the Relight node (Relight test will not run)."
    fi
fi

# Exact Python versions of the proven pod #1 (pip freeze 2026-10-18, 10/10 recipes). Installed LAST so the
# loose ranges in the node requirements above end up at the very versions that passed. torch is held by
# the constraints file. connect.sh setup copies pod-lock.txt next to this script.
LOCK="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/pod-lock.txt"
if [[ -f "$LOCK" ]]; then
    say "Pinning Python packages to pod-lock.txt"
    progress_now "pip: pinning packages to the proven list (pod-lock.txt)"
    # --no-deps: the proven env is NOT resolver-clean (albumentationsx 2.5.1 wants albucore 0.2.21, the pod
    # runs 0.0.24 and works, 10/10 recipes), so a normal resolve fails. --no-deps lays down the exact versions.
    # Proven on pod #1: `uv pip install --dry-run --no-deps -r pod-lock.txt` = "Would make no changes".
    pipi --no-deps -r "$LOCK" -c "$CONSTRAINTS"
else
    warn "pod-lock.txt not found next to setup-pod.sh; Python packages are NOT pinned (newer versions may break nodes)."
fi

progress_step addons done; progress_step finish running
say "Workflow templates (reference copies)"
progress_now "Getting the workflow templates"
clone_at "$POD_ROOT/workflow_templates" "$TEMPLATES_REPO" "$TEMPLATES_PIN"

# Put the official LTX-2.5 example graphs where the ComfyUI sidebar can open them.
WF_DIR="$COMFY/user/default/workflows/ltx-2.5-examples"
mkdir -p "$WF_DIR"
if [[ -d "$COMFY/custom_nodes/ComfyUI-LTXVideo/example_workflows/2.5" ]]; then
    cp -rn "$COMFY/custom_nodes/ComfyUI-LTXVideo/example_workflows/2.5/." "$WF_DIR/" || true
fi
find "$POD_ROOT/workflow_templates" -name 'video_ltx2_5_*.json' -exec cp -n {} "$WF_DIR/" \; || true

# Placeholder inputs (added 2026-10-18, Render Dev). ComfyUI validates EVERY LoadImage/LoadAudio/LoadVideo
# node at submit, even when a switch (use_image=false) means the node is never used. The app's graphs carry
# these default filenames, so a text-only run fails "Invalid image file: FluxMachine_00013_.png" without them.
say "Placeholder input files for the app's graphs"
IN="$COMFY/input"; mkdir -p "$IN"
for f in FluxMachine_00013_.png last.png motion_track_input.jpg; do
    [[ -f "$IN/$f" ]] || ffmpeg -v error -f lavfi -i color=c=gray:s=1024x576 -frames:v 1 "$IN/$f"
done
# NEVER example.png: it is ComfyUI's own git-tracked cartoon girl, and it became frame 0 of every IC-LoRA /
# union / reimagine clip whenever no image was sent (t_e6f186ca). Recipes now cut the optional image
# branch out (manifest omitWhenMissing); with the file gone, any stale graph that still names it fails
# loudly (value_not_in_list) instead of rendering the cartoon. Re-done on every run because git pull restores it.
if [[ -f "$IN/example.png" ]]; then mv -f "$IN/example.png" "$POD_ROOT/example.png.disabled"; fi
[[ -f "$IN/driving_audio.mp3" ]] || ffmpeg -v error -f lavfi -i anullsrc=r=44100:cl=mono -t 1 "$IN/driving_audio.mp3"
for f in source.mp4 example.mp4 input.mp4; do
    [[ -f "$IN/$f" ]] || ffmpeg -v error -f lavfi -i color=c=gray:s=512x288:r=24 -t 1 -pix_fmt yuv420p "$IN/$f"
done

# ---------- 4. models ----------
# `hf download <repo> <path-in-repo> --local-dir models/` keeps the repo's sub-folder,
# and the LTX-2.5 repo's folders (diffusion_models/, text_encoders/, vae/, ...) match ComfyUI's.
M="$COMFY/models"
get() {   # get <repo> <file-in-repo>   (skips files that are already there)
    local repo="$1" file="$2"
    if [[ -s "$M/$file" ]]; then echo "  have  $file"; return; fi
    echo "  fetch $repo :: $file"
    "$VENV/bin/hf" download "$repo" "$file" --local-dir "$M" >/dev/null \
        || warn "Download failed: $repo $file (gated? did you click 'Agree and access'? wrong name?)"
}

# SKIP_MODELS=yes (boot.sh): install-ltx-package.sh is already downloading every one of these files in parallel —
# don't fetch them a second time, one by one (2026-11-12 speed-up). DepthCrafter (4c) is not in the package: kept.
if [[ "${SKIP_MODELS:-}" != "yes" ]]; then
say "LTX-2.5 models (set: $MODEL_SET)"
LTX=Lightricks/LTX-2.5
# Needed by every set:
get "$LTX" "vae/ltx-2.5-video-vae-bf16.safetensors"
get "$LTX" "vae/ltx-2.5-audio-vae-bf16.safetensors"
get "$LTX" "latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors"
get "Comfy-Org/gemma-4" "text_encoders/gemma4_e2b_it_bf16.safetensors"   # prompt enhancer
if [[ "$MODEL_SET" == "bf16" || "$MODEL_SET" == "both" ]]; then
    get "$LTX" "diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors"   # 42 GB
    get "$LTX" "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors"          # 26 GB
fi
if [[ "$MODEL_SET" == "int8" || "$MODEL_SET" == "both" ]]; then
    get "$LTX" "diffusion_models/ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors"  # 21.5 GB
    get "$LTX" "text_encoders/gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors"        # 15.4 GB
    get "$LTX" "vae/ltx-2.5-video-vae-conv-bf16.safetensors"
fi

# ---------- 4b. ALL LTX tool add-ons (IC-LoRAs), so every documented tool is ready on day one ----------
# Added 2026-10-18 (Axon). List checked against huggingface.co/api/models/Lightricks/* that day.
# Each add-on is small (0.2-1.7 GB, about 19 GB together) and runs on the 2.5 base model.
# Some official 2.5 workflows REUSE a 2.3 add-on (inpaint/outpaint, union control, motion track, tiled HDR,
# pixel upscaler x4). Those are add-on files only, NOT the 2.3 base model, so they are included.
# Skip with ADDONS=none.
if [[ "${ADDONS:-all}" != "none" ]]; then
    say "LTX tool add-ons (IC-LoRAs)"
    mkdir -p "$M/loras"
    ADDON_LIST=(
        "LTX-2.5-22b-IC-LoRA-SDR-To-HDR|ltx-2.5-22b-ic-lora-sdr-to-hdr-1.0.safetensors"
        "LTX-2.5-22b-IC-LoRA-SDR-To-HDR|ltx-2.5-22b-ic-lora-sdr-to-hdr-scene-emb.safetensors"
        "LTX-2.5-22b-IC-LoRA-Alpha-Gen|ltx-2.5-22b-ic-lora-alpha-gen-0.9.safetensors"
        "LTX-2.5-22b-IC-LoRA-Layout-To-Render|ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors"
        "LTX-2.5-22b-IC-LoRA-Refine-Details|ltx-2.5-22b-ic-lora-refine-details-1.0.safetensors"
        "LTX-2.5-22b-IC-LoRA-Restore|ltx-2.5-22b-ic-lora-restore-1.0.safetensors"
        "LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler|ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors"
        "LTX-2.5-22b-IC-LoRA-Clean-Plate|ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors"
        "LTX-2.5-22b-IC-LoRA-Colorization|ltx-2.5-22b-ic-lora-colorization-0.9.safetensors"
        "LTX-2.5-22b-IC-LoRA-Day-To-Night|ltx-2.5-22b-ic-lora-day-to-night-0.9.safetensors"
        "LTX-2.5-22b-IC-LoRA-Deblur|ltx-2.5-22b-ic-lora-deblur-0.9.safetensors"
        "LTX-2.5-22b-IC-LoRA-Decompression|ltx-2.5-22b-ic-lora-decompression-0.9.safetensors"
        "LTX-2.5-22b-IC-LoRA-Ingredients|ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors"
        "LTX-2.5-22b-IC-LoRA-Water-Simulation|ltx-2.5-22b-ic-lora-water-simulation-0.9.safetensors"
        "LTX-2.3-22b-IC-LoRA-In-Outpainting|ltx-2.3-22b-ic-lora-in-outpainting-0.9.safetensors"
        "LTX-2.3-22b-IC-LoRA-Union-Control|ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors"
        "LTX-2.3-22b-IC-LoRA-Motion-Track-Control|ltx-2.3-22b-ic-lora-motion-track-control-ref0.5.safetensors"
        "LTX-2.3-22b-IC-LoRA-HDR|ltx-2.3-22b-ic-lora-hdr-0.9.safetensors"
        "LTX-2.3-22b-IC-LoRA-HDR|ltx-2.3-22b-ic-lora-hdr-scene-emb.safetensors"
        "LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler|ltx-2.3-22b-ic-lora-pixel-spatial-upscaler-x4-0.9.safetensors"
    )
    for entry in "${ADDON_LIST[@]}"; do
        repo="Lightricks/${entry%%|*}"; file="${entry##*|}"
        dir=loras; [[ "$file" == *scene-emb* ]] && dir=embeddings   # HDR scene files: Lightricks' loader reads models/embeddings
        mkdir -p "$M/$dir"
        if [[ -f "$M/$dir/$file" ]]; then echo "  have $file"; continue; fi
        get "$repo" "$file"
        if [[ -f "$M/$file" ]]; then mv -n "$M/$file" "$M/$dir/"; fi
        [[ -f "$M/$dir/$file" ]] || warn "Add-on missing after download: $file (open https://huggingface.co/$repo, click 'Agree and access')"
    done
    echo "  LTX add-ons now in models/loras: $(ls "$M/loras" | grep -c 'ltx-2\.[35]-22b-')"
fi

fi  # SKIP_MODELS

# ---------- 4c. DepthCrafter weights (ungated, ~7.5 GB) ----------
# The DepthCrafter node downloads these on its FIRST run and skips the download if the folder exists, so a
# half-finished folder breaks it. Fetch them here, complete, at the same revisions the node pins (nodes.py @ f469414d).
say "DepthCrafter weights (for union-control / reimagine-combined)"
progress_now "Downloading the DepthCrafter weights (~7.5 GB)"
DC="$M/depthcrafter"
if [[ ! -s "$DC/tencent_DepthCrafter/diffusion_pytorch_model.safetensors" ]]; then
    "$VENV/bin/hf" download tencent/DepthCrafter config.json diffusion_pytorch_model.safetensors \
        --revision c1a22b53f8abf80cd0b025adf29e637773229eca --local-dir "$DC/tencent_DepthCrafter" >/dev/null \
        || warn "DepthCrafter UNet download failed"
else echo "  have  depthcrafter/tencent_DepthCrafter"; fi
if [[ ! -s "$DC/stabilityai_stable-video-diffusion-img2vid-xt/unet/diffusion_pytorch_model.fp16.safetensors" ]]; then
    "$VENV/bin/hf" download stabilityai/stable-video-diffusion-img2vid-xt \
        feature_extractor/preprocessor_config.json image_encoder/config.json image_encoder/model.fp16.safetensors \
        scheduler/scheduler_config.json unet/config.json unet/diffusion_pytorch_model.fp16.safetensors \
        vae/config.json vae/diffusion_pytorch_model.fp16.safetensors model_index.json \
        --revision 9e43909513c6714f1bc78bcb44d96e733cd242aa \
        --local-dir "$DC/stabilityai_stable-video-diffusion-img2vid-xt" >/dev/null \
        || warn "SVD-xt (DepthCrafter base) download failed"
else echo "  have  depthcrafter/stabilityai_stable-video-diffusion-img2vid-xt"; fi

if [[ "$ALLOW_LTX23" == "yes" && "${SKIP_MODELS:-}" != "yes" ]]; then
    say "LTX-2.3 test files (ALLOW_LTX23=yes)"
    get "Lightricks/LTX-2.3" "ltx-2.3-22b-dev.safetensors"                      # 46 GB
    get "Lightricks/LTX-2.3" "ltx-2.3-22b-distilled-lora-384-1.1.safetensors"
    get "Lightricks/LTX-2.3" "ltx-2.3-spatial-upscaler-x2-1.1.safetensors"
    get "Lightricks/LTX-2.3-22b-LoRA-Foley-V2A" "ltx-2.3-22b-lora-foley-v2a-1.0.safetensors"
    get "Lightricks/LTX-2.3-22b-IC-LoRA-DubIt" "ltx-2.3-22b-ic-lora-dubit-0.9.safetensors"
    get "Lightricks/LTX-2.3-22b-IC-LoRA-Relight" "ltx-2.3-22b-ic-lora-relight-1.0.safetensors"
    # These land in models/ root because the repos have no sub-folders; move them where ComfyUI looks.
    mkdir -p "$M/checkpoints" "$M/loras" "$M/latent_upscale_models"
    if [[ -f "$M/ltx-2.3-22b-dev.safetensors" ]]; then mv -n "$M/ltx-2.3-22b-dev.safetensors" "$M/checkpoints/"; fi
    for f in ltx-2.3-22b-distilled-lora-384-1.1.safetensors ltx-2.3-22b-lora-foley-v2a-1.0.safetensors \
             ltx-2.3-22b-ic-lora-dubit-0.9.safetensors ltx-2.3-22b-ic-lora-relight-1.0.safetensors; do
        if [[ -f "$M/$f" ]]; then mv -n "$M/$f" "$M/loras/"; fi
    done
    if [[ -f "$M/ltx-2.3-spatial-upscaler-x2-1.1.safetensors" ]]; then mv -n "$M/ltx-2.3-spatial-upscaler-x2-1.1.safetensors" "$M/latent_upscale_models/"; fi
    echo "  (The Gemma 3 encoder for the 2.3 graphs comes with the LTX package step: comfy_gemma_3_12B_it.safetensors.)"
else
    echo "  LTX-2.3: skipped (ALLOW_LTX23 empty). Note: the 2.5 example graphs name 'ltx-2.3-22b-dev.safetensors'"
    echo "  in their GemmaAPITextEncode node — test #0b in test-plan.md checks whether they run without it."
fi

# ---------- 5. start script ----------
say "Writing $POD_ROOT/start-comfy.sh"
cat > "$POD_ROOT/start-comfy.sh" <<EOF
#!/usr/bin/env bash
# Starts ComfyUI on 127.0.0.1:8188 inside tmux session "comfy", plus a VRAM logger in session "vram".
# Usage:  start-comfy.sh            -> full 80 GB card
#         start-comfy.sh cap24      -> pretend to be a 24 GB card (the "would it fit the 3090?" test)
set -euo pipefail
MODE="\${1:-full}"
EXTRA=()
if [[ "\$MODE" == "cap24" ]]; then EXTRA=(--reserve-vram 56); fi
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
tmux kill-session -t comfy 2>/dev/null || true
tmux kill-session -t vram 2>/dev/null || true
STAMP="\$(date +%Y%m%d-%H%M%S)"
tmux new-session -d -s vram "nvidia-smi --query-gpu=timestamp,memory.used,utilization.gpu --format=csv -lms 500 > '$LOGS/vram-\$MODE-\$STAMP.csv'"
tmux new-session -d -s comfy "cd '$COMFY' && '$PY' main.py --listen 127.0.0.1 --port 8188 --enable-manager --enable-cors-header http://localhost:3000 \${EXTRA[*]} 2>&1 | tee '$LOGS/comfy-\$MODE-\$STAMP.log'"
echo "ComfyUI starting (mode: \$MODE). Logs: $LOGS   Watch: tmux attach -t comfy"
EOF
chmod +x "$POD_ROOT/start-comfy.sh"

mkdir -p "$COMFY/input/stems"

# ---------- 6. start + health check ----------
say "Starting ComfyUI"
progress_now "Starting ComfyUI and waiting for it to answer"
"$POD_ROOT/start-comfy.sh" full
for _ in $(seq 1 60); do
    if curl -fsS http://127.0.0.1:8188/system_stats >/dev/null 2>&1; then
        echo "ComfyUI is up on 127.0.0.1:8188 (pod-local only)."
        curl -fsS http://127.0.0.1:8188/system_stats | jq -c '.system.python_version, .devices[0].name' || true
        say "Done. Disk used:"
        du -sh "$M" || true
        progress_step finish done
        exit 0
    fi
    sleep 5
done
die "ComfyUI did not answer within 5 minutes. Look at: tmux attach -t comfy   or   ls $LOGS"
