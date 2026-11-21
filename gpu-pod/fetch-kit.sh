#!/usr/bin/env bash
# fetch-kit.sh — the rented pod's ENTRYPOINT (the app runs it as `bash -c`; its text is pinned in
# src/lib/cloud-gpu/gpu-kit.generated.ts as GPU_KIT_FETCH_SH by scripts/build-gpu-kit.mjs).
# The kit no longer rides in the rent request (RunPod caps a request body at 100 KB): the app puts the exact kit in its
# own storage and hands the pod KIT_URL (a signed link) + KIT_SHA256. NOTHING from the kit runs until its sha256 matches.
# Refusal → a plain reason on the container log AND on :8888 (/gate/status answers phase "failed:kit"), so the app's
# clock shows why and stops the pod at once. BOOT_KIT_FILE / BOOT_KIT_DIR / BOOT_NO_SERVE: overrides for the bash test.
set -uo pipefail
KIT_FILE="${BOOT_KIT_FILE:-/root/kit.tar.gz}"
KIT_DIR="${BOOT_KIT_DIR:-/root/kit-boot}"
refuse() {
    echo "boot: $1" >&2
    [[ -n "${BOOT_NO_SERVE:-}" ]] && exit 4
    exec python3 - "$1" <<'PY'
import json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
body = json.dumps({"phase": "failed:kit", "ok": False, "detail": sys.argv[1]}).encode()
allowed = [o for o in os.environ.get("GATE_ALLOWED_ORIGINS", "").split(",") if o]
class H(BaseHTTPRequestHandler):
    def cors(self):
        o = self.headers.get("Origin", "")
        if o in allowed:
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()
    def do_GET(self):
        self.send_response(200); self.cors(); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(body)
    do_POST = do_GET
    def log_message(self, *a): pass
HTTPServer(("0.0.0.0", 8888), H).serve_forever()
PY
}
[[ -n "${KIT_URL:-}" ]] || refuse "the pod was started without the address of Story Town's setup package (KIT_URL) — this is our bug."
[[ "${KIT_SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || refuse "the pod was started without the setup package's fingerprint (KIT_SHA256) — this is our bug."
curl -fsSL --retry 3 --max-time 300 -o "$KIT_FILE" "$KIT_URL" || refuse "could not download Story Town's setup package (the link may have expired)."
got="$(sha256sum "$KIT_FILE" | cut -d' ' -f1)"
[[ "$got" == "$KIT_SHA256" ]] || refuse "Story Town's setup package did not match its fingerprint (expected ${KIT_SHA256:0:12}…, got ${got:0:12}…) — refusing to run it."
mkdir -p "$KIT_DIR" && tar xzf "$KIT_FILE" -C "$KIT_DIR" gpu-pod/boot.sh || refuse "Story Town's setup package is not a valid kit."
unset KIT_URL
export KIT_FILE
exec bash "$KIT_DIR/gpu-pod/boot.sh"
