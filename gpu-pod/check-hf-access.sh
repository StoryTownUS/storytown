#!/usr/bin/env bash
# check-hf-access.sh — runs on the LAPTOP. Checks that your Hugging Face token can download every
# Lightricks file the rented GPU needs, WITHOUT downloading them (asks for the first 16 bytes only).
# Prints one line per model page: OK, or the link to open and click "Agree and access".
# Token: $HF_TOKEN, else ~/.cache/huggingface/token. Never printed.
set -uo pipefail
TOK="${HF_TOKEN:-}"; [[ -z "$TOK" && -s "$HOME/.cache/huggingface/token" ]] && TOK="$(<"$HOME/.cache/huggingface/token")"
[[ -n "$TOK" ]] || { echo "No token. Make one at https://huggingface.co/settings/tokens (type: Read), then run:"; echo "  mkdir -p ~/.cache/huggingface && (umask 077; read -rsp 'Paste token: ' t; echo \"\$t\" > ~/.cache/huggingface/token); echo"; exit 1; }
user=$(curl -s -m 15 -H "Authorization: Bearer $TOK" https://huggingface.co/api/whoami-v2 | grep -o '"name":"[^"]*"' | head -1)
echo "Token belongs to: ${user:-UNKNOWN (token rejected?)}"
# The list = the whole LTX package (ltx-package.tsv), so this check and the installer never drift apart.
ok=0; bad=0
while IFS=$'\t' read -r repo f folder name; do
  [[ "$repo" =~ ^# || -z "$repo" ]] && continue
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 -r 0-15 -L -H "Authorization: Bearer $TOK" "https://huggingface.co/$repo/resolve/main/$f")
  if [[ "$code" == 200 || "$code" == 206 ]]; then ok=$((ok+1)); else bad=$((bad+1)); echo "NEEDS 'Agree and access' ($code): https://huggingface.co/$repo"; fi
done < "$(dirname "$0")/ltx-package.tsv"
echo "$ok OK, $bad need a click."
[[ $bad == 0 ]]
