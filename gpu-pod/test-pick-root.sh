#!/usr/bin/env bash
# INSTALL-ROOT LOCK (owner 2026-11-14, the 300 GB rule): pick-root.sh chooses by REAL free space. A fake `df` on PATH
# answers per folder (FAKE_GB_<name>). Run from src/__tests__/gpu-kit-url-lock.test.ts (CI) or by hand.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/workspace" "$T/root"
cat > "$T/bin/df" <<'DF'
#!/usr/bin/env bash
v="FAKE_GB_$(basename "${@: -1}")"
printf 'Filesystem 1-blocks Used Available Capacity Mounted on\noverlay 0 0 %s 0%% /\n' "$(( ${!v:-0} * 1000000000 ))"
DF
chmod +x "$T/bin/df"
fails=0
pick() { PATH="$T/bin:$PATH" PICK_BASES="$T/workspace $T/root" FAKE_GB_workspace="$1" FAKE_GB_root="$2" bash "$HERE/pick-root.sh"; }
check() { if [[ "$2" == "$3" ]]; then echo "✅ $1"; else echo "❌ $1 — got: $2"; fails=$((fails+1)); fi; }

check "/workspace 20 GB + container 350 GB → the container disk" "$(pick 20 350)" "$T/root/storytown 350"
check "/workspace 400 GB → /workspace" "$(pick 400 350)" "$T/workspace/storytown 400"
out="$(pick 20 120)"; rc=$?
check "both small → refused, plain reason" "$rc $out" "1 The GPU has only 120 GB free — this GPU's install needs 300 GB. Stopped; nothing installed."
check "exactly 300 GB is enough" "$(pick 0 300)" "$T/root/storytown 300"
rmdir "$T/workspace"
check "no /workspace at all → the container disk" "$(pick 999 348)" "$T/root/storytown 348"
[[ $fails == 0 ]] && echo "INSTALL-ROOT LOCK OK" || { echo "INSTALL-ROOT LOCK FAILED: $fails"; exit 1; }
