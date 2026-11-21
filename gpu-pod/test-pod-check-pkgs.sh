#!/usr/bin/env bash
# LOCK for pod-check.sh's "Python pkgs = pod-lock.txt" row (2026-11-11: two harmless EXTRA packages failed it and the
# runner terminated an otherwise READY pod). Extras → ✅ with a note; a locked package missing or changed → ❌.
# Runs the row's real code (extracted from pod-check.sh) on four cases. CI: .github/workflows/lab-lock.yml
set -uo pipefail
BLOCK="$(sed -n '/changed="\$(grep/,/^    fi$/p' "$(dirname "$0")/pod-check.sh" | sed 's/^    //')"
[[ -n "$BLOCK" ]] || { echo "❌ could not find the package row in pod-check.sh"; exit 1; }
T="$(mktemp -d)"; HOME="$T"; printf 'a==1\nz==4\n' > "$T/pod-lock.txt"
row() { RESULT="$1"; }
fails=0
case_() {  # case_ <name> <want ok|no> <lock> <freeze>
    d="$(diff <(printf "$3" | sort -f) <(printf "$4" | sort -f))"; RESULT=""
    eval "$BLOCK" >/dev/null 2>&1
    if [[ "$RESULT" == "$2" ]]; then echo "✅ $1 → $2"; else echo "❌ $1 → got '$RESULT', want '$2'"; fails=$((fails+1)); fi
}
case_ "only extra packages (the 2026-11-11 case)" ok 'a==1\nz==4\n' 'a==1\nz==4\ntzdata==2026.6\nlazy-importer==0.1.0\n'
case_ "a locked package at another version"      no 'a==1\nz==4\n' 'a==2\nz==4\n'
case_ "a locked package missing"                 no 'a==1\nz==4\n' 'a==1\n'
case_ "exact match"                              ok 'a==1\nz==4\n' 'a==1\nz==4\n'
# The LTX package row names a file sitting in the WRONG folder and the fix (live 2026-11-12: HDR scene file in loras/).
W="$(mktemp -d)"; mkdir -p "$W/root/ComfyUI/models/loras"; echo "$W/root" > "$W/.storytown-pod-root"
head -c 2000 /dev/zero > "$W/root/ComfyUI/models/loras/x-scene-emb.safetensors"
printf 'repo\tp\tembeddings\tx-scene-emb.safetensors\n' > "$W/p.tsv"
out="$(HOME="$W" bash "$(dirname "$0")/pod-check.sh" "$W/p.tsv" 2>&1)"
if grep -q 'WRONG FOLDER: it is at loras/x-scene-emb.safetensors' <<<"$out" && grep -q '❌ LTX package' <<<"$out"; then
    echo "✅ a file in the wrong folder fails the row and says where it is"; else echo "❌ wrong-folder file not named"; fails=$((fails+1)); fi
rm -rf "$W"
rm -rf "$T"
[[ $fails == 0 ]] && echo "PKG-ROW LOCK OK" || { echo "PKG-ROW LOCK FAILED: $fails"; exit 1; }
