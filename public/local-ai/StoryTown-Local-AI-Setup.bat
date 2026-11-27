@echo off
REM ============================================================
REM  StoryTown - Free Local AI Setup (Windows, double-click)
REM  Installs Ollama, allows the app to talk to it, and
REM  downloads the AI model. No developer tools needed.
REM ============================================================
setlocal enableextensions

REM Model the app runs on. Public + tool-capable by default.
if "%STORYTOWN_MODEL%"=="" (
  set "MODEL=hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M"
) else (
  set "MODEL=%STORYTOWN_MODEL%"
)

echo.
echo ==========================================================
echo   StoryTown - Free Local AI Setup
echo   Installs Ollama + downloads the model (%MODEL%)
echo ==========================================================
echo.

REM --- 1. Is Ollama already installed? ---
where ollama >nul 2>nul
if %errorlevel%==0 (
  echo [1/4] Ollama already installed.
  goto ORIGINS
)

echo [1/4] Installing Ollama (via winget)...
winget install --id Ollama.Ollama -e --silent --accept-package-agreements --accept-source-agreements
if %errorlevel% neq 0 (
  echo.
  echo Could not auto-install with winget.
  echo Please install Ollama from https://ollama.com/download and run this again.
  echo Opening the download page now...
  start https://ollama.com/download
  pause
  exit /b 1
)
REM winget may not refresh PATH in this window; add the default install dir.
set "PATH=%PATH%;%LOCALAPPDATA%\Programs\Ollama"

:ORIGINS
REM --- 2. Allow the StoryTown website to reach the local server (CORS) ---
echo [2/4] Allowing StoryTown to talk to your local AI...
setx OLLAMA_ORIGINS "*" >nul
set "OLLAMA_ORIGINS=*"

REM --- 3. Make sure the server is running ---
echo [3/4] Starting the Ollama server...
start "" /b ollama serve >nul 2>nul
REM give it a moment to come up
timeout /t 3 /nobreak >nul

REM --- 4. Download the model ---
echo [4/4] Downloading the AI model. This is large and can take a while...
ollama pull %MODEL%
if %errorlevel% neq 0 (
  echo.
  echo The model download did not finish. You can re-run this file to resume.
  pause
  exit /b 1
)

echo.
echo ==========================================================
echo   Done! Go back to StoryTown - it will detect the local
echo   AI automatically. The Assistant Director now runs free
echo   on your computer.
echo ==========================================================
echo.
echo You can close this window.
pause
