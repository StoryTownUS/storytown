#!/usr/bin/env bash
# pick-root.sh — WHERE the pod installs, by REAL free space, never by "the folder exists" (owner 2026-11-14: the full
# LTX pack needs 300 GB; RunPod may add a small /workspace volume — its v2 reply example shows a 20 GB one).
# /workspace if it has >= NEED_GB free, else the container disk (/root), else refuse BEFORE anything is downloaded.
# Prints "<install root> <free GB>"; on refusal prints the plain reason and exits 1.
# PICK_BASES / NEED_GB: overrides for the bash test (test-pick-root.sh). GB = 10^9 bytes, as RunPod sizes disks.
need="${NEED_GB:-300}"; best=0
for base in ${PICK_BASES:-/workspace /root}; do
    [[ -d "$base" && -w "$base" ]] || continue
    gb="$(df -P -B1 "$base" 2>/dev/null | awk 'NR==2 {printf "%d", $4 / 1e9}')"
    [[ "$gb" =~ ^[0-9]+$ ]] || continue
    (( gb >= need )) && { echo "$base/storytown $gb"; exit 0; }
    (( gb > best )) && best=$gb
done
echo "The GPU has only $best GB free — this GPU's install needs $need GB. Stopped; nothing installed."
exit 1
