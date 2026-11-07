@echo off
title Urdu Caption Studio
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is needed for development launch. Install the packaged app from dist-desktop for standalone use.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo Installing project dependencies for the first launch...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERROR] Dependency installation failed.
    pause
    exit /b 1
  )
)

call npm run desktop
if errorlevel 1 pause
