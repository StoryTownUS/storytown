#!/usr/bin/env bash
# BOOT-ORDER LOCK (the 2026-11-12 speed-up). Runs the REAL boot.sh (profile "train") with stand-in install scripts and
# checks (run A: the kit as KIT_FILE, as the app's fetch-kit.sh hands it over; run B: split over STORYTOWN_KIT + _2, the lab runner's way): model downloads start BEFORE the software install finishes and the two OVERLAP; a failed download still
# fails the boot loudly (failed:package); run C: no POD_ROOT + a fake df (50 GB) → failed:disk, nothing downloaded. Needs aiohttp (boot starts the real gate). CI: lab-lock.yml
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fails=0
ok() { if [[ "$1" == yes ]]; then echo "✅ $2"; else echo "❌ $2"; fails=$((fails+1)); fi; }

run_boot() {  # run_boot <dir> <FAIL_DL 0|1> [small-disk] → leaves $1/status.json and $1/order
    local T="$1"; mkdir -p "$T/src/gpu-pod/gate" "$T/src/workflows/x" "$T/home" "$T/pod"
    cp "$HERE/boot.sh" "$HERE/pick-root.sh" "$HERE/ltx-package.tsv" "$HERE/pod-lock.txt" "$HERE/recipe-check.py" "$HERE/setup-pod.sh" "$HERE/progress.sh" "$T/src/gpu-pod/"
    cp "$HERE/gate/gate.py" "$HERE/gate/train_api.py" "$HERE/gate/dfr_api.py" "$T/src/gpu-pod/gate/"
    echo '{}' > "$T/src/workflows/x/manifest.json"
    cat > "$T/src/gpu-pod/install-ltx-package.sh" <<EOF
echo "dl-start \$(date +%s.%N)" >> "$T/order"; sleep 2
[[ "$2" == 1 ]] && { echo "FAILED fake — download failed"; exit 1; }
echo "dl-end \$(date +%s.%N)" >> "$T/order"
EOF
    cat > "$T/src/gpu-pod/setup-trainer.sh" <<EOF
echo "setup-start \$(date +%s.%N)" >> "$T/order"; sleep 2; echo "setup-end \$(date +%s.%N)" >> "$T/order"
EOF
    printf 'echo "✅ trainer (fake)"\n' > "$T/src/gpu-pod/train-check.sh"
    tar czf "$T/kit.tar.gz" -C "$T/src" .
    local kit; kit="$(base64 -w0 < "$T/kit.tar.gz")"
    local how=(KIT_FILE="$T/kit.tar.gz")
    [[ "$2" == 1 ]] && how=(STORYTOWN_KIT="${kit:0:$((${#kit} / 2))}" STORYTOWN_KIT_2="${kit:$((${#kit} / 2))}")
    local root=(POD_ROOT="$T/pod") path="$PATH"
    if [[ "${3:-}" == small-disk ]]; then  # no POD_ROOT: boot picks by free space; a fake df says 50 GB everywhere
        mkdir -p "$T/bin"; printf '#!/bin/sh\nprintf "F 1 U A C M\\nx 0 0 50000000000 0%%%% /\\n"\n' > "$T/bin/df"; chmod +x "$T/bin/df"
        root=(PICK_BASES="$T/pod"); path="$T/bin:$PATH"
    fi
    printf 'MemTotal:       83886080 kB\n' > "$T/meminfo"; echo max > "$T/cgroup-mem"   # an 80 GB pod (CI runners have 16)
    ( cd "$T" && exec setsid env -i MEMINFO="$T/meminfo" CGROUP_MEM="$T/cgroup-mem" PATH="$path" HOME="$T/home" BOOT_KIT="$T/kit" BOOT_STATUS="$T/status.json" BOOT_LOG="$T/boot.log" \
        "${root[@]}" PROFILE=train GATE_PORT=$((20000 + RANDOM % 20000)) "${how[@]}" \
        STORYTOWN_GPU_TOKEN="$(printf 't%.0s' {1..40})" HF_TOKEN=dummy bash "$T/src/gpu-pod/boot.sh" > "$T/out" 2>&1 ) &
    local pid=$!
    for _ in $(seq 1 120); do
        grep -qE '"phase": "(ready|failed[^"]*)"' "$T/status.json" 2>/dev/null && break
        sleep 0.25
    done
    kill -- -"$(ps -o pgid= "$pid" | tr -d ' ')" 2>/dev/null || pkill -f "$T/kit" 2>/dev/null
    wait "$pid" 2>/dev/null
}
t_of() { awk -v k="$1" '$1==k {print $2}' "$2/order"; }

A="$(mktemp -d)"; run_boot "$A" 0
ok "$(grep -q '"phase": "ready"' "$A/status.json" 2>/dev/null && echo yes)" "train profile boots to ready"
ds="$(t_of dl-start "$A")"; de="$(t_of dl-end "$A")"; ss="$(t_of setup-start "$A")"; se="$(t_of setup-end "$A")"
ok "$([[ -n "$ds" && -n "$se" ]] && awk "BEGIN{exit !($ds < $se)}" && echo yes)" "downloads start before the software install ends"
ok "$([[ -n "$ss" && -n "$de" ]] && awk "BEGIN{exit !($ss < $de)}" && echo yes)" "software install starts before the downloads end (they overlap)"
ok "$(grep -q 'downloads finished' "$A/boot.log" 2>/dev/null && echo yes)" "boot log records how long the downloads took"
steps() { python3 -c 'import json,sys; print(" ".join(f"{x["id"]}={x["state"]}" for x in json.load(open(sys.argv[1]))["steps"]))' "$1/status.json" 2>/dev/null; }
ok "$([[ "$(steps "$A")" == "models=done trainer=done check=done" ]] && echo yes)" "status lists the train steps, all done ($(steps "$A"))"

B="$(mktemp -d)"; run_boot "$B" 1
ok "$(grep -q '"phase": "failed:package"' "$B/status.json" 2>/dev/null && echo yes)" "a failed download fails the boot loudly (failed:package)"
ok "$([[ "$(steps "$B")" == "models=failed trainer=done check=pending" ]] && echo yes)" "…and its step says failed ($(steps "$B"))"
C="$(mktemp -d)"; run_boot "$C" 0 small-disk
ok "$(grep -q '"phase": "failed:disk"' "$C/status.json" 2>/dev/null && grep -q 'only 50 GB free' "$C/status.json" && echo yes)" "too little free disk → failed:disk with the plain reason"
ok "$([[ ! -s "$C/order" ]] && echo yes)" "…and nothing was downloaded or installed"
rm -rf "$A" "$B" "$C"
[[ $fails == 0 ]] && echo "BOOT-ORDER LOCK OK" || { echo "BOOT-ORDER LOCK FAILED: $fails"; exit 1; }
