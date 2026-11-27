#!/usr/bin/env bash
# pod-check.sh — runs ON THE POD. READ-ONLY readiness check: installs nothing, downloads nothing, restarts nothing.
# Prints one ✅/❌ line per item and exits 1 if anything is ❌.  From the laptop:  ./connect.sh check
# Use this BEFORE any install step: if a line is ✅, that thing is there — do not install it again.
set -uo pipefail
PKG="${1:-$HOME/ltx-package.tsv}"
ROOT="$(cat "$HOME/.storytown-pod-root" 2>/dev/null || echo /workspace/storytown)"
C="$ROOT/ComfyUI"; M="$C/models"; U=http://127.0.0.1:8188
bad=0
row() { if [[ "$1" == ok ]]; then printf '✅ %-36s %s\n' "$2" "$3"; else printf '❌ %-36s %s\n' "$2" "$3"; bad=$((bad+1)); fi; }

g="$(nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv,noheader 2>/dev/null | head -1)"
[[ -n "$g" ]] && row ok GPU "$g" || row no GPU "nvidia-smi gave nothing"

[[ -d "$C/.git" ]] && row ok "ComfyUI folder" "$C @ $(git -C "$C" rev-parse --short HEAD)" || row no "ComfyUI folder" "not at $C (run ./connect.sh setup)"

ss="$(curl -s -m 10 "$U/system_stats")"
if [[ -n "$ss" ]]; then
    row ok "ComfyUI running" "$(jq -r '"v\(.system.comfyui_version) · py \(.system.python_version|split(" ")[0]) · torch \(.system.pytorch_version)"' <<<"$ss")"
else
    row no "ComfyUI running" "no answer on $U (start: $ROOT/start-comfy.sh)"
fi

cors="$(curl -s -m 10 -o /dev/null -D - -X OPTIONS -H 'Origin: http://localhost:3000' "$U/prompt" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}')"
[[ "$cors" == "http://localhost:3000" ]] && row ok CORS "$cors" || row no CORS "got '${cors:-none}', want http://localhost:3000"

listen="$(ss -ltnp 2>/dev/null | awk '$4 ~ /:8188$/ {print $4}' | head -1)"
[[ "$listen" == 127.0.0.1:8188 ]] && row ok "Listens pod-local only" "$listen" || row no "Listens pod-local only" "got '${listen:-nothing}' (must be 127.0.0.1:8188, never open)"

if [[ -n "$ss" ]]; then
    q="$(curl -s -m 10 "$U/queue" | jq -r '"\(.queue_running|length) running, \(.queue_pending|length) waiting"')"
    row ok Queue "$q"
    oi="$(curl -s -m 60 "$U/object_info" | jq -r '[.[] | .python_module] | unique | .[]')"
    # STG fix (gpu-pod/patches/ltxvideo-stg-attention-container.patch, LTX PR #580): ComfyUI >= 0.40 wraps attention
    # inputs; without the unwrap in stg.py every STG > 0 recipe crashes at SamplerCustomAdvanced.
    cv="$(jq -r '.system.comfyui_version // ""' <<<"$ss")"; stg_note=""
    if grep -q '_attn_tensor(v)' "$C/custom_nodes/ComfyUI-LTXVideo/stg.py" 2>/dev/null; then stg_note=" + STG fix (LTX PR #580)"; fi
    if [[ "$(printf '%s\n' 0.40 "${cv#v}" | sort -V | head -1)" == 0.40 ]]; then
        if grep -qE '_attn_tensor\(v\)|take\(\)' "$C/custom_nodes/ComfyUI-LTXVideo/stg.py" 2>/dev/null; then row ok "STG fix (ComfyUI $cv)" "stg.py unwraps AttentionTensorContainer"
        else row no "STG fix (ComfyUI $cv)" "stg.py lacks the LTX PR #580 fix — every STG recipe will crash (rerun setup-pod.sh)"; fi
    fi
    for pack in ComfyUI-LTXVideo ComfyUI-KJNodes ComfyUI_essentials ComfyUI-VideoHelperSuite comfyui_controlnet_aux \
                ComfyUI-Video-Depth-Anything ComfyMath ComfyUI-DepthCrafter-Nodes Sphere-Light-Render-ComfyUI; do
        if grep -qx "custom_nodes.$pack" <<<"$oi"; then row ok "node: $pack" "$(git -C "$C/custom_nodes/$pack" rev-parse --short HEAD 2>/dev/null)$([[ $pack == ComfyUI-LTXVideo ]] && echo "$stg_note")"
        elif [[ -d "$C/custom_nodes/$pack" ]]; then row no "node: $pack" "folder there but not loaded (import failed? restart?)"
        else row no "node: $pack" "not installed"; fi
    done
    [[ -d "$C/custom_nodes/ComfyUI-Manager" ]] && row ok "node: ComfyUI-Manager" "$(git -C "$C/custom_nodes/ComfyUI-Manager" rev-parse --short HEAD)" || row no "node: ComfyUI-Manager" "not installed"
fi

if [[ -f "$PKG" ]]; then
    n=0; miss=(); ext=0
    while IFS=$'\t' read -r repo path folder name; do
        [[ "$repo" =~ ^# || -z "$repo" ]] && continue
        n=$((n+1)); f="$M/$folder/$name"
        if [[ -e "$f" && "$(stat -Lc%s "$f")" -gt 1000 ]]; then
            [[ -L "$f" && "$(readlink -f "$f")" != "$ROOT"/* ]] && ext=$((ext+1))
        else
            # in the wrong folder? (live 2026-11-12: HDR scene files in loras/, the loader reads embeddings/)
            elsewhere="$(find "$M" -name "$name" -not -path "$f" 2>/dev/null | head -1)"
            if [[ -n "$elsewhere" ]]; then miss+=("$folder/$name  WRONG FOLDER: it is at ${elsewhere#"$M"/} — fix: POST /gate/repair (or GPU-REPAIR.md)")
            else miss+=("$folder/$name  (https://huggingface.co/$repo)"); fi
        fi
    done < "$PKG"
    [[ ${#miss[@]} == 0 ]] && row ok "LTX package" "$n / $n files" || row no "LTX package" "$((n-${#miss[@]})) / $n files"
    for x in "${miss[@]}"; do echo "     missing: $x"; done
    [[ $ext == 0 ]] || echo "     note: $ext file(s) are links to a disk outside $ROOT (lost if that disk goes)"
else
    row no "LTX package" "$PKG not on the pod (./connect.sh package copies it)"
fi

[[ -s "$M/depthcrafter/tencent_DepthCrafter/diffusion_pytorch_model.safetensors" && \
   -s "$M/depthcrafter/stabilityai_stable-video-diffusion-img2vid-xt/unet/diffusion_pytorch_model.fp16.safetensors" ]] \
    && row ok "DepthCrafter weights" "models/depthcrafter" || row no "DepthCrafter weights" "missing (first union-control render would download ~7.5 GB)"

# Python packages must equal pod-lock.txt (the proven pod's pip freeze). Read-only compare, no install.
UV="$(command -v uv || echo "$HOME/.local/bin/uv")"
if [[ -f "$HOME/pod-lock.txt" && -x "$UV" ]]; then
    d="$(diff <(grep -v '^#' "$HOME/pod-lock.txt" | sort -f) \
              <("$UV" pip freeze --python "$ROOT/venv/bin/python" 2>/dev/null | grep -vE '^(torch|torchvision|torchaudio)==' | sort -f))"
    # A lock line missing or at another version (`<`) = ❌ (a proven package changed). A package that is only EXTRA
    # (`>`, its name not in the lock — e.g. a newer base image's tzdata) = ✅ with a note: it changes nothing proven.
    # (2026-11-11: two harmless extras failed this row and terminated an otherwise READY pod.)
    changed="$(grep '^<' <<<"$d")"   # every locked line still present → whatever remains (`>`) can only be extras
    extras="$(grep '^>' <<<"$d")"
    if [[ -z "$changed" ]]; then
        row ok "Python pkgs = pod-lock.txt" "$(grep -vc '^#' "$HOME/pod-lock.txt") packages exact${extras:+ · $(grep -c . <<<"$extras") extra (not in lock): $(sed 's/^> //' <<<"$extras" | tr '\n' ' ')}"
    else
        row no "Python pkgs = pod-lock.txt" "$(grep -c . <<<"$changed") locked package(s) missing or at another version"
        grep '^[<>]' <<<"$d" | head -10 | sed 's/^/     /'
    fi
else
    row no "Python pkgs = pod-lock.txt" "pod-lock.txt or uv missing on the pod (./connect.sh check copies the lock)"
fi

# No stock cartoon (t_e6f186ca): ComfyUI's git-tracked input/example.png must not exist on the pod.
if [[ -f "$ROOT/ComfyUI/input/example.png" ]]; then row no "No example.png" "input/example.png present - rerun setup-pod.sh (it moves it out)"
else row ok "No example.png" "stock cartoon removed from ComfyUI/input"; fi

# Every app GPU recipe: all its node types loaded + every model file name in ComfyUI's lists.
if [[ -n "$ss" && -f "$HOME/recipe-check.py" && -d "$HOME/recipes/workflows" ]]; then
    rc="$("$ROOT/venv/bin/python" "$HOME/recipe-check.py" "$HOME/recipes/workflows" "$U" 2>&1)"; rcx=$?
    sed 's/^/   /' <<<"$rc"
    summary="$(tail -1 <<<"$rc")"
    if [[ $rcx == 0 ]]; then row ok "App recipes" "all ${summary%%/*} recipes ready"; else row no "App recipes" "$summary"; fi
else
    row no "App recipes" "not checked (ComfyUI down, or ~/recipes missing — run ./connect.sh check from the laptop)"
fi

echo "   disk: models $(du -sh "$M" 2>/dev/null | cut -f1), free on root $(df -h --output=avail / | tail -1 | xargs)"
echo; [[ $bad == 0 ]] && echo "READY: all checks passed." || echo "NOT READY: $bad check(s) failed."
[[ $bad == 0 ]]
