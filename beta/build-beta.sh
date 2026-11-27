#!/bin/bash
# ═══════════════════════════════════════════════
#  Story Town — Build Beta Package
#  Creates a ZIP ready to share with testers
# ═══════════════════════════════════════════════

set -e

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BETA_DIR="$PROJECT_DIR/beta"
STAGING_DIR="/tmp/storytown-beta-staging"
OUTPUT_ZIP="$HOME/Desktop/StoryTown-Beta.zip"

echo ""
echo "  📖 Building Story Town Beta Package..."
echo ""

# Clean staging
rm -rf "$STAGING_DIR"
mkdir -p "$STAGING_DIR/StoryTown-Beta/app"

# Copy project files (exclude heavy/dev stuff)
echo "  [1/3] Copying project files..."
rsync -a \
    --exclude='node_modules' \
    --exclude='.git' \
    --exclude='.next' \
    --exclude='beta' \
    --exclude='.DS_Store' \
    --exclude='*.log' \
    "$PROJECT_DIR/" "$STAGING_DIR/StoryTown-Beta/app/"

# Copy install script
echo "  [2/3] Adding installer..."
cp "$BETA_DIR/Install Story Town.command" "$STAGING_DIR/StoryTown-Beta/"
chmod +x "$STAGING_DIR/StoryTown-Beta/Install Story Town.command"

# Add a README
cat > "$STAGING_DIR/StoryTown-Beta/README.txt" << 'EOF'
═══════════════════════════════════════
  Story Town — Beta v0.1
═══════════════════════════════════════

Welcome to the Story Town beta!

TO INSTALL:
  1. Double-click "Install Story Town.command"
  2. Follow the on-screen instructions
  3. When done, double-click "Story Town" on your Desktop to launch

REQUIREMENTS:
  - macOS 12+ (Monterey or later)
  - Internet connection (for AI generation)
  - ~500MB free disk space

TROUBLESHOOTING:
  - If the installer says "unidentified developer":
    Right-click → Open → click "Open" in the dialog
  - If port 3000 is busy:
    Close any other local web servers first
  - Need help? Contact the team.

═══════════════════════════════════════
EOF

# Create ZIP
echo "  [3/3] Creating ZIP..."
cd "$STAGING_DIR"
rm -f "$OUTPUT_ZIP"
zip -r -q "$OUTPUT_ZIP" "StoryTown-Beta/"

# Cleanup
rm -rf "$STAGING_DIR"

SIZE=$(du -h "$OUTPUT_ZIP" | cut -f1)
echo ""
echo "  ✅ Beta package created!"
echo "  📦 $OUTPUT_ZIP ($SIZE)"
echo ""
