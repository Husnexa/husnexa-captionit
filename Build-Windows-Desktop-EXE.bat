@echo off
title Build Urdu Caption Studio Desktop App
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Install Node.js LTS before building the desktop app.
  pause
  exit /b 1
)

echo Installing locked project dependencies...
call npm ci --legacy-peer-deps
if errorlevel 1 (
  echo [ERROR] Dependency installation failed.
  pause
  exit /b 1
)

echo Building the standalone Windows desktop application...
call npm run desktop:exe
if errorlevel 1 (
  echo [ERROR] Desktop packaging failed.
  pause
  exit /b 1
)

echo.
echo Build complete. Run the Urdu Caption Studio Setup installer in dist-desktop.
pause
