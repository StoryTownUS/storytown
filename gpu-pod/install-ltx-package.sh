#!/usr/bin/env bash
# install-ltx-package.sh — runs ON THE POD. Installs the FULL LTX package listed in ltx-package.tsv.
# Safe to re-run: files already present at the right size are skipped. Downloads PARALLEL (default 8) at a time.
# Token: HF_TOKEN in the env (connect.sh setup sends it over stdin). Never written to a file except a 0600 temp
# that is deleted at the end.
# Ends with a CHECK table: every line of the package = OK / MISSING. Exit 1 if anything is missing.
set -uo pipefail
PKG="${1:-$HOME/ltx-package.tsv}"
ROOT="$(cat "$HOME/.storytown-pod-root" 2>/dev/null || echo /workspace/storytown)"
M="$ROOT/ComfyUI/models"
[[ -n "${HF_TOKEN:-}" ]] || { echo "ERROR: HF_TOKEN not set" >&2; exit 1; }
[[ -f "$PKG" ]] || { echo "ERROR: $PKG not found" >&2; exit 1; }

size_of() {  # expected size from the HF API (follows LFS)
    curl -sfI -L -H "Authorization: Bearer $HF_TOKEN" "https://huggingface.co/$1/resolve/main/$2" \
        | tr -d '\r' | awk 'tolower($1)=="x-linked-size:"{s=$2} tolower($1)=="content-length:"{c=$2} END{print (s?s:c)}'
}
fetch_one() {
    local repo="$1" path="$2" folder="$3" name="$4"
    local dest="$M/$folder/$name"
    mkdir -p "$M/$folder"
    local want; want="$(size_of "$repo" "$path")"
    # -L: a file moved to the pod's other disk and linked back counts if its size is right; a wrong stand-in link is replaced.
    if [[ -e "$dest" && -n "$want" && "$(stat -Lc%s "$dest")" == "$want" ]]; then echo "have   $name"; return 0; fi
    [[ -L "$dest" ]] && rm -f "$dest"
    echo "fetch  $name ($(( ${want:-0} / 1000000000 )) GB)"
    for try in 1 2 3; do
        curl -sSfL -C - --retry 5 -H "Authorization: Bearer $HF_TOKEN" -o "$dest.part" \
            "https://huggingface.co/$repo/resolve/main/$path" && break
        sleep 5
    done
    if [[ -n "$want" && -e "$dest.part" && "$(stat -Lc%s "$dest.part")" == "$want" ]]; then
        if [[ -L "$dest.part" ]]; then t="$(readlink -f "$dest.part")"; mv -f "$t" "${t%.part}"; rm -f "$dest.part"; ln -s "${t%.part}" "$dest"; else mv -f "$dest.part" "$dest"; fi; echo "OK     $name"
    else
        local why="download failed"
        [[ -z "$want" ]] && why="no access: click 'Agree and access' on https://huggingface.co/$repo"
        [[ "$(df --output=avail -B1 "$M/$folder" | tail -1)" -lt 2000000000 ]] && why="DISK FULL (rent with --disk-size 350)"
        rm -f "$dest.part"; echo "FAILED $name — $why"
    fi
}
export -f fetch_one size_of; export M HF_TOKEN

# Sizes first (16 HEAD requests at a time, a few seconds): "<dest path> TAB <bytes>" in $PKG.sizes, so the gate can
# say "12.4 of 61 GB · 8 of 58 files" from the bytes on disk while the downloads run (gate.py download_progress).
grep -v '^#' "$PKG" | grep -v '^\s*$' | while IFS=$'\t' read -r repo path folder name; do
    printf '%s\0%s\0%s\0' "$repo" "$path" "$M/$folder/$name"
done | xargs -0 -n3 -P16 bash -c 'printf "%s\t%s\n" "$2" "$(size_of "$0" "$1")"' > "$PKG.sizes.tmp" && mv -f "$PKG.sizes.tmp" "$PKG.sizes"

grep -v '^#' "$PKG" | grep -v '^\s*$' | while IFS=$'\t' read -r repo path folder name; do
    printf '%s\0%s\0%s\0%s\0' "$repo" "$path" "$folder" "$name"
done | xargs -0 -n4 -P"${PARALLEL:-8}" bash -c 'fetch_one "$0" "$1" "$2" "$3"'   # 8 at a time (was 4)

# ---- APP NAMES: a "lora_blank" placeholder some recipes name ----
# 2026-11-14 (maker-recipes): the int8 transformer + int8 Gemma names are NO LONGER linked to the bf16 files — that
# made the user's "low VRAM (INT8)" choice silently run BF16. The real int8 files are in ltx-package.tsv now; a recipe
# defaults to the docs' BF16 reference stack and swaps all three files only when the user picks INT8 (manifest
# `settings` modelBuild). A stand-in link left by an older install is replaced by fetch_one (size check).
echo; echo "=== App file-name stand-ins"
link_as() {  # link_as <folder> <app-name> <real-file-in-same-folder>
    local d="$M/$1"
    if [[ -e "$d/$2" && ! -L "$d/$2" ]]; then echo "real   $1/$2"; return; fi
    if [[ -s "$d/$3" ]]; then ln -sfn "$3" "$d/$2"; echo "link   $1/$2 -> $3"; else echo "SKIP   $1/$2 (target $3 missing)"; fi
}
# lora_blank is loaded at strength 0.0 (an empty slot); any small real LoRA works.
link_as loras lora_blank.safetensors ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors

# ---- CHECK: the whole package must be present ----
echo; echo "=== LTX package check"
miss=0; n=0
while IFS=$'\t' read -r repo path folder name; do
    [[ "$repo" =~ ^# || -z "$repo" ]] && continue
    n=$((n+1)); f="$M/$folder/$name"
    if [[ -e "$f" && "$(stat -Lc%s "$f")" -gt 1000 ]]; then :; else echo "MISSING $folder/$name"; miss=$((miss+1)); fi
done < "$PKG"
echo "$((n-miss)) / $n files present.  Disk: $(du -sh "$M" | cut -f1)"
[[ $miss == 0 ]] || exit 1
