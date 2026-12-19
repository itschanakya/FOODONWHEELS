@echo off
title Food on Wheels POS
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo Building POS frontend...
  call npm run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

set "POS_PORT=4177"
set "URL=http://127.0.0.1:%POS_PORT%"

powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri '%URL%/api/health' -TimeoutSec 2; if ($r.app -eq 'food-on-wheels') { exit 0 } else { exit 2 } } catch { exit 1 }"
if errorlevel 2 (
  echo Port %POS_PORT% is already in use by another application!
  pause
  exit /b 1
)
if errorlevel 1 (
  echo Starting Food on Wheels POS server on %URL% ...
  start "Food on Wheels POS Server" /min cmd /c "node server/index.mjs"
  timeout /t 2 /nobreak >nul
)

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=%URL%
  exit /b 0
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=%URL%
  exit /b 0
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=%URL%
  exit /b 0
)
if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" (
  start "" "%LocalAppData%\Google\Chrome\Application\chrome.exe" --app=%URL%
  exit /b 0
)

start "" "%URL%"
