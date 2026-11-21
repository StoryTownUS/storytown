#!/usr/bin/env bash
# train-check.sh — runs ON THE POD. READ-ONLY readiness rows for the trainer (profiles "train" / "both").
# Same row format as pod-check.sh; exit 1 if any row is ❌. Ends with a real config check: the "smoke" preset built
# by make_config.py must pass Lightricks' own LtxTrainerConfig against the files actually on this pod.
set -uo pipefail
ROOT="$(cat "$HOME/.storytown-pod-root" 2>/dev/null || echo /workspace/storytown)"
T="$ROOT/LTX-2"; PY="$T/.venv/bin/python"; M="$ROOT/ComfyUI/models"; K="$ROOT/train-kit"
bad=0
row() { if [[ "$1" == ok ]]; then printf '✅ %-36s %s\n' "$2" "$3"; else printf '❌ %-36s %s\n' "$2" "$3"; bad=$((bad+1)); fi; }

[[ -d "$T/.git" ]] && row ok "LTX-2 (ltx-trainer)" "$(git -C "$T" rev-parse --short HEAD)" || row no "LTX-2 (ltx-trainer)" "not at $T"
out="$("$PY" -c 'import torch, ltx_trainer; print(torch.__version__, torch.cuda.is_available())' 2>&1 | tail -1)"
[[ "$out" == *" True" ]] && row ok "trainer venv + GPU" "torch $out" || row no "trainer venv + GPU" "${out:-no python at $PY}"
for f in diffusion_models/ltx-2.5-22b-dev-transformer-bf16.safetensors text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors \
         vae/ltx-2.5-video-vae-bf16.safetensors vae/ltx-2.5-audio-vae-bf16.safetensors; do
    [[ -s "$M/$f" ]] && row ok "model: $(basename "$f" .safetensors)" "$(du -h "$M/$f" | cut -f1)" || row no "model: $(basename "$f")" "missing in $M"
done
# stdout only: nanobind prints leak warnings to stderr at interpreter EXIT, after a successful import — they are not a failure
dfr_err="$(mktemp)"; out="$("$PY" -c 'import ltx_pipelines.dfr_pipeline; print("ok")' 2>"$dfr_err" | tail -1)"
[[ "$out" == ok ]] || out="$(grep -v -i 'nanobind\|leaked' "$dfr_err" | tail -1)"; rm -f "$dfr_err"
[[ "$out" == ok ]] && row ok "DFR pipeline (fidelity render)" "ltx_pipelines.dfr_pipeline imports" || row no "DFR pipeline (fidelity render)" "${out:0:200}"
[[ -f "$K/make_config.py" && -f "$K/run_train.py" ]] && row ok "StoryTown training kit" "$K" || row no "StoryTown training kit" "missing $K"

# real check: the smoke preset → Lightricks' own config checker, against this pod's real files
J="$(mktemp -d)"; echo '[]' > "$J/dataset.json"
printf '%s' '{"preset":"smoke","trigger":"SMOKE_T","bucket":[512,512,49],"previews":["a red ball rolls"]}' > "$J/c.json"
if "$PY" "$K/make_config.py" "$J/c.json" "$T" "$M" "$J" > "$J/config.yaml" 2> "$J/err" \
   && "$PY" -c "import yaml,sys; from ltx_trainer.config import LtxTrainerConfig as C; C.from_dict(yaml.safe_load(open(sys.argv[1])), mode='preprocess')" "$J/config.yaml" 2>> "$J/err"; then
    row ok "config check (smoke preset)" "Lightricks' checker accepts it"
else row no "config check (smoke preset)" "$(tail -c 300 "$J/err")"; fi
rm -rf "$J"
echo; [[ $bad == 0 ]] && echo "TRAINER READY: all checks passed." || { echo "TRAINER NOT READY: $bad check(s) failed."; exit 1; }
