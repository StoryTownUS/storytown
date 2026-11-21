#!/bin/bash
# ═══════════════════════════════════════════════
#  Story Town — Beta Installer for macOS
#  Double-click this file to install Story Town
# ═══════════════════════════════════════════════

BOLD='\033[1m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

INSTALL_DIR="$HOME/StoryTown"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

clear
echo ""
echo -e "${CYAN}═══════════════════════════════════════════${NC}"
echo -e "${BOLD}  📖 Story Town — Beta Installer${NC}"
echo -e "${CYAN}═══════════════════════════════════════════${NC}"
echo ""

# ── Step 1: Check for Node.js ──
echo -e "${BOLD}[1/4]${NC} Checking for Node.js..."

# Ensure Homebrew PATH is available (Apple Silicon)
if [[ -f /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
elif [[ -f /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
fi

if command -v node &>/dev/null; then
    NODE_VERSION=$(node -v)
    echo -e "  ${GREEN}✓${NC} Found Node.js ${NODE_VERSION}"
else
    echo -e "  ${YELLOW}⚠${NC} Node.js not found. Need to install it."
    echo ""
    
    # Check for Homebrew first
    if ! command -v brew &>/dev/null; then
        echo -e "  ${CYAN}Installing Homebrew (macOS package manager)...${NC}"
        echo -e "  ${YELLOW}Note: This requires an internet connection.${NC}"
        echo ""
        
        if ! /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"; then
            echo ""
            echo -e "  ${RED}✗ Homebrew installation failed.${NC}"
            echo -e "  ${YELLOW}This usually means your internet is blocking the download.${NC}"
            echo -e "  ${YELLOW}Try again on a different network (e.g., phone hotspot).${NC}"
            echo ""
            echo -e "  ${BOLD}Alternatively, install Node.js manually:${NC}"
            echo -e "  1. Go to ${CYAN}https://nodejs.org${NC}"
            echo -e "  2. Download the macOS installer"
            echo -e "  3. Install it"
            echo -e "  4. Run this installer again"
            echo ""
            echo "  Press any key to close..."
            read -n 1
            exit 1
        fi
        
        # Add to PATH for this session
        if [[ -f /opt/homebrew/bin/brew ]]; then
            eval "$(/opt/homebrew/bin/brew shellenv)"
        fi
        echo -e "  ${GREEN}✓${NC} Homebrew installed"
    else
        echo -e "  ${GREEN}✓${NC} Homebrew already installed"
    fi
    
    echo -e "  ${CYAN}Installing Node.js...${NC}"
    if ! brew install node; then
        echo ""
        echo -e "  ${RED}✗ Node.js installation failed.${NC}"
        echo -e "  ${YELLOW}Try again on a different network, or install manually:${NC}"
        echo -e "  1. Go to ${CYAN}https://nodejs.org${NC}"
        echo -e "  2. Download the macOS installer"
        echo -e "  3. Install it"
        echo -e "  4. Run this installer again"
        echo ""
        echo "  Press any key to close..."
        read -n 1
        exit 1
    fi
    
    echo -e "  ${GREEN}✓${NC} Node.js installed: $(node -v)"
fi

# ── Step 2: Copy project files ──
echo -e "${BOLD}[2/4]${NC} Installing Story Town to ${INSTALL_DIR}..."
if [ -d "$INSTALL_DIR" ]; then
    echo -e "  ${YELLOW}↻${NC} Updating existing installation..."
    # Keep node_modules if they exist to speed up reinstall
    if [ -d "$INSTALL_DIR/node_modules" ]; then
        mv "$INSTALL_DIR/node_modules" /tmp/storytown_node_modules_bak 2>/dev/null || true
    fi
    rm -rf "$INSTALL_DIR"
fi

mkdir -p "$INSTALL_DIR"

# Copy everything from the app folder
rsync -a --exclude='node_modules' \
         --exclude='.git' \
         --exclude='.next' \
         --exclude='beta' \
         "$SCRIPT_DIR/app/" "$INSTALL_DIR/"

# Restore node_modules backup if it exists
if [ -d /tmp/storytown_node_modules_bak ]; then
    mv /tmp/storytown_node_modules_bak "$INSTALL_DIR/node_modules"
    echo -e "  ${GREEN}✓${NC} Files updated (kept existing dependencies)"
else
    echo -e "  ${GREEN}✓${NC} Files copied"
fi

# ── Step 3: Install dependencies ──
echo -e "${BOLD}[3/4]${NC} Installing dependencies (this may take 1-2 minutes)..."
cd "$INSTALL_DIR"

if ! npm install --legacy-peer-deps 2>&1 | tail -5; then
    echo ""
    echo -e "  ${RED}✗ Dependency installation failed.${NC}"
    echo -e "  ${YELLOW}This usually means npm can't reach the registry.${NC}"
    echo -e "  ${YELLOW}Check your internet connection and try running this installer again.${NC}"
    echo ""
    echo "  Press any key to close..."
    read -n 1
    exit 1
fi
echo -e "  ${GREEN}✓${NC} Dependencies installed"

# ── Step 4: Create Desktop launcher ──
echo -e "${BOLD}[4/4]${NC} Creating desktop launcher..."

LAUNCHER="$HOME/Desktop/Story Town.command"
cat > "$LAUNCHER" << 'LAUNCHER_EOF'
#!/bin/bash
# ═══════════════════════════════════════
#  Story Town — Launch
# ═══════════════════════════════════════

# Ensure Homebrew PATH (Apple Silicon)
if [[ -f /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
elif [[ -f /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
fi

cd "$HOME/StoryTown" || { echo "Story Town not found. Please re-run the installer."; read -n 1; exit 1; }

# Kill any existing instance on port 3000
lsof -ti:3000 2>/dev/null | xargs kill -9 2>/dev/null
sleep 0.5

clear
echo ""
echo "  📖 Story Town is starting..."
echo "  Your browser will open shortly."
echo ""
echo "  ╭─────────────────────────────────╮"
echo "  │  Keep this window open while    │"
echo "  │  using Story Town.              │"
echo "  │                                 │"
echo "  │  Press Ctrl+C to stop.          │"
echo "  ╰─────────────────────────────────╯"
echo ""

# Open browser after the server starts
(sleep 5 && open http://localhost:3000) &

# Start the dev server
npm run dev
LAUNCHER_EOF

chmod +x "$LAUNCHER"
echo -e "  ${GREEN}✓${NC} Launcher created on Desktop"

# ── Done! ──
echo ""
echo -e "${CYAN}═══════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}  ✅ Installation complete!${NC}"
echo -e "${CYAN}═══════════════════════════════════════════${NC}"
echo ""
echo -e "  To launch Story Town:"
echo -e "  ${BOLD}Double-click \"Story Town\" on your Desktop${NC}"
echo ""
echo -e "  ${YELLOW}First time? macOS may ask you to right-click"
echo -e "  → Open instead of double-clicking.${NC}"
echo ""
echo -e "  Press any key to close this installer..."
read -n 1
