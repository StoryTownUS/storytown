#!/bin/bash
# ============================================================
#  StoryTown - Free Local AI Setup (macOS, double-click)
#  Installs Ollama, allows the app to talk to it, and
#  downloads the AI model. No developer tools needed.
#  (Double-clickable: .command opens in Terminal.)
# ============================================================

MODEL="${STORYTOWN_MODEL:-hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M}"

echo ""
echo "=========================================================="
echo "  StoryTown - Free Local AI Setup"
echo "  Installs Ollama + downloads the model ($MODEL)"
echo "=========================================================="
echo ""

# --- 1. Ollama installed? ---
if command -v ollama >/dev/null 2>&1; then
    echo "[1/4] Ollama already installed."
else
    echo "[1/4] Installing Ollama..."
    if command -v brew >/dev/null 2>&1; then
        brew install ollama
    else
        echo "Homebrew not found. Opening the Ollama download page —"
        echo "install the app, then double-click this file again."
        open "https://ollama.com/download"
        read -n 1 -s -r -p "Press any key to close."
        exit 1
    fi
fi

# --- 2. Allow the StoryTown website to reach the local server (CORS) ---
echo "[2/4] Allowing StoryTown to talk to your local AI..."
launchctl setenv OLLAMA_ORIGINS "*" 2>/dev/null || true
export OLLAMA_ORIGINS="*"

# --- 3. Ensure the server is running ---
echo "[3/4] Starting the Ollama server..."
if ! curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1; then
    (ollama serve >/dev/null 2>&1 &) || true
    sleep 3
fi

# --- 4. Download the model ---
echo "[4/4] Downloading the AI model. This is large and can take a while..."
if ! ollama pull "$MODEL"; then
    echo ""
    echo "The model download did not finish. Re-run this file to resume."
    read -n 1 -s -r -p "Press any key to close."
    exit 1
fi

echo ""
echo "=========================================================="
echo "  Done! Go back to StoryTown - it detects the local AI"
echo "  automatically. The Assistant Director now runs free"
echo "  on your computer."
echo "=========================================================="
echo ""
read -n 1 -s -r -p "Press any key to close."
