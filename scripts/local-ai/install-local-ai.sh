#!/usr/bin/env bash
# Assistant Director — Local AI Installer (macOS / Linux)
# ─────────────────────────────────────────────────────────────
# One-click "free AI" setup for StoryTown users with no API key.
# Finds/installs the latest Ollama, then pulls the Muse model so
# the Assistant Director can run 100% locally.
#
# Run:  bash install-local-ai.sh
# Idempotent: safe to re-run; skips anything already present.

set -euo pipefail
MODEL="${STORYTOWN_LOCAL_MODEL:-hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M}"

step() { printf "\n=== %s ===\n" "$1"; }

echo "StoryTown — Local Assistant Director setup"
echo "This installs Ollama + the '$MODEL' model so the AD works with no API key."

# ── 1. Ollama ──
step "Checking Ollama"
if command -v ollama >/dev/null 2>&1; then
    echo "Ollama already installed: $(ollama --version 2>&1 | head -1)"
else
    echo "Installing the latest Ollama..."
    if [[ "$(uname)" == "Darwin" ]]; then
        if command -v brew >/dev/null 2>&1; then
            brew install ollama
        else
            echo "Homebrew not found. Download the app from https://ollama.com/download and re-run this script."
            exit 1
        fi
    else
        # Official Linux one-liner (auto-detects arch, installs latest).
        curl -fsSL https://ollama.com/install.sh | sh
    fi
    command -v ollama >/dev/null 2>&1 || { echo "Ollama not on PATH; open a new shell and re-run."; exit 1; }
    echo "Ollama installed."
fi

# ── 2. Ensure the server is running ──
step "Starting the Ollama server"
if ! curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1; then
    (ollama serve >/dev/null 2>&1 &) || true
    for _ in $(seq 1 20); do
        sleep 1
        curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1 && break
    done
fi
if curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1; then
    echo "Ollama server is up on http://localhost:11434"
else
    echo "WARNING: could not confirm the server; try 'ollama serve' in another terminal."
fi

# ── 3. Pull the model ──
step "Downloading the '$MODEL' model (large — first run can take a while)"
if ollama list 2>/dev/null | grep -q "${MODEL%%:*}"; then
    echo "Model '$MODEL' already present — skipping download."
else
    ollama pull "$MODEL"
fi

# ── 4. Verify ──
step "Verifying"
if curl -fsS http://localhost:11434/api/tags 2>/dev/null | grep -q "${MODEL%%:*}"; then
    echo ""
    echo "✓ Done. The Assistant Director can now run locally with '$MODEL'."
    echo "  In StoryTown → Settings, choose the Local (Ollama) provider."
else
    echo "WARNING: model not visible yet; re-run if the AD can't reach it."
fi
