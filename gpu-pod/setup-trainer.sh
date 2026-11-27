#!/usr/bin/env bash
# setup-trainer.sh — runs ON THE POD (boot.sh, profiles "train" and "both"). Installs Lightricks' ltx-trainer exactly as
# their quick-start says (git clone LTX-2 + uv sync), pinned, plus our launcher/config builder. Safe to re-run.
# Model files: the trainer reads the SAME LTX-2.5 files the render profile installs (Dev transformer, Gemma 4 encoder,
# video + audio VAE) from $POD_ROOT/ComfyUI/models — boot.sh installs just those four for the "train" profile.
set -euo pipefail
LTX2_REPO="https://github.com/Lightricks/LTX-2.git"
LTX2_PIN="4f521619ae0029e8fbb64d555030c2b121a33b4f"   # 2026-11-04 — the commit the Training Studio presets are locked against
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -z "${POD_ROOT:-}" ]]; then
    POD_ROOT="$(cat "$HOME/.storytown-pod-root" 2>/dev/null || true)"
    [[ -n "$POD_ROOT" ]] || { if [[ -d /workspace && -w /workspace ]]; then POD_ROOT=/workspace/storytown; else POD_ROOT=/root/storytown; fi; }
fi
mkdir -p "$POD_ROOT"; echo "$POD_ROOT" > "$HOME/.storytown-pod-root"
say() { echo; echo "=== $*"; }
# shellcheck source=progress.sh
source "$HERE/progress.sh" 2>/dev/null || progress_now() { :; }   # the app's "now" line (boot.sh marks the step itself)

say "System packages (git, ffmpeg)"
progress_now "apt: installing git, ffmpeg"
export DEBIAN_FRONTEND=noninteractive
SUDO=""; [[ "$(id -u)" == "0" ]] || SUDO="sudo"
command -v ffmpeg >/dev/null && command -v git >/dev/null || { $SUDO apt-get update -qq && $SUDO apt-get install -y -qq git ffmpeg curl jq >/dev/null; }
command -v uv >/dev/null || { curl -LsSf https://astral.sh/uv/install.sh | sh; }
export PATH="$HOME/.local/bin:$PATH"

say "LTX-2 (ltx-trainer) @ ${LTX2_PIN:0:8}"
T="$POD_ROOT/LTX-2"
progress_now "Getting Lightricks' LTX-2 trainer code"
[[ -d "$T/.git" ]] || git clone -q "$LTX2_REPO" "$T"
git -C "$T" fetch -q origin "$LTX2_PIN" 2>/dev/null || git -C "$T" fetch -q --all
git -C "$T" checkout -q "$LTX2_PIN"
progress_now "uv sync: installing the trainer's Python packages"
(cd "$T" && uv sync)                                  # Lightricks' documented install: workspace + deps in $T/.venv

say "StoryTown training kit"
mkdir -p "$POD_ROOT/train-kit" "$POD_ROOT/train-jobs"
cp "$HERE/train/make_config.py" "$HERE/train/run_train.py" "$POD_ROOT/train-kit/"

say "Trainer import + GPU check"
progress_now "Checking the trainer can see the GPU"
"$T/.venv/bin/python" - <<'PY'
import torch, ltx_trainer  # noqa
from ltx_trainer.config import LtxTrainerConfig  # noqa
import ltx_pipelines.dfr_pipeline  # noqa — Lightricks' DFR (the gate's /gate/dfr door) from the same pinned checkout
assert torch.cuda.is_available(), "torch in the trainer venv cannot see the GPU"
print("ltx-trainer + ltx-pipelines (DFR) ok · torch", torch.__version__, "· GPU", torch.cuda.get_device_name(0))
PY
