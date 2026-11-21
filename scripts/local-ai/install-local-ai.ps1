# Assistant Director - Local AI Installer (Windows / PowerShell)
# -------------------------------------------------------------
# One-click "free AI" setup for StoryTown users with no API key.
# Finds/installs the latest Ollama, then pulls the Muse model so
# the Assistant Director can run 100% locally.
#
# Run:  Right-click -> "Run with PowerShell"   (or)   powershell -ExecutionPolicy Bypass -File install-local-ai.ps1
# Idempotent: safe to re-run; skips anything already present.

$ErrorActionPreference = 'Stop'
$Model = if ($env:STORYTOWN_LOCAL_MODEL) { $env:STORYTOWN_LOCAL_MODEL } else { 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M' }
$ModelBase = $Model.Split(':')[0]

function Write-Step($m) { Write-Host "`n=== $m ===" -ForegroundColor Cyan }
function Test-Ollama { $null -ne (Get-Command ollama -ErrorAction SilentlyContinue) }

Write-Host "StoryTown - Local Assistant Director setup" -ForegroundColor Green
Write-Host "This installs Ollama plus the '$Model' model so the AD works with no API key."

# -- 1. Ollama --
Write-Step "Checking Ollama"
if (Test-Ollama) {
    $ver = (ollama --version) 2>&1 | Select-Object -First 1
    Write-Host "Ollama already installed: $ver"
} else {
    Write-Host "Installing the latest Ollama for Windows..."
    $installer = Join-Path $env:TEMP 'OllamaSetup.exe'
    Invoke-WebRequest -Uri 'https://ollama.com/download/OllamaSetup.exe' -OutFile $installer -UseBasicParsing
    Write-Host "Running the Ollama installer (silent)..."
    Start-Process -FilePath $installer -ArgumentList '/VERYSILENT','/NORESTART' -Wait
    $env:Path += ';' + (Join-Path $env:LOCALAPPDATA 'Programs\Ollama')
    if (-not (Test-Ollama)) { throw "Ollama installed but not on PATH yet. Close and reopen this window, then re-run." }
    Write-Host "Ollama installed."
}

# -- 2. Ensure the server is running --
Write-Step "Starting the Ollama server"
$up = $false
try { Invoke-WebRequest -Uri 'http://localhost:11434/api/tags' -UseBasicParsing -TimeoutSec 3 | Out-Null; $up = $true } catch {}
if (-not $up) {
    Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Seconds 1
        try { Invoke-WebRequest -Uri 'http://localhost:11434/api/tags' -UseBasicParsing -TimeoutSec 2 | Out-Null; $up = $true; break } catch {}
    }
}
if ($up) { Write-Host "Ollama server is up on http://localhost:11434" } else { Write-Warning "Could not confirm the server. Start it with 'ollama serve' and re-run." }

# -- 3. Pull the model --
Write-Step "Downloading the '$Model' model (large - first run can take a while)"
$have = $false
try { if ((ollama list) 2>&1 | Select-String -SimpleMatch $ModelBase) { $have = $true } } catch {}
if ($have) {
    Write-Host "Model '$Model' already present - skipping download."
} else {
    ollama pull $Model
}

# -- 4. Verify --
Write-Step "Verifying"
try {
    $tags = (Invoke-WebRequest -Uri 'http://localhost:11434/api/tags' -UseBasicParsing).Content
    if ($tags -match [regex]::Escape($ModelBase)) {
        Write-Host "`nDone. The Assistant Director can now run locally with '$Model'." -ForegroundColor Green
        Write-Host "In StoryTown -> Settings, choose the Local (Ollama) provider."
    } else {
        Write-Warning "Model not visible in the server list yet; re-run this script if the AD cannot reach it."
    }
} catch {
    Write-Warning "Server not reachable for final check. Start it with 'ollama serve' and re-run."
}
