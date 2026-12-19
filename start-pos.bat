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
set "URL=http://localhost:%POS_PORT%"

netstat -ano | findstr ":%POS_PORT% " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto OPEN_BROWSER

echo Starting Food on Wheels POS server on %URL% ...
start "Food on Wheels POS Server" cmd /k "node server/index.mjs"
set /a TRIES=0

:WAIT_SERVER
set /a TRIES+=1
netstat -ano | findstr ":%POS_PORT% " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto OPEN_BROWSER
if %TRIES% LSS 15 (
  timeout /t 1 /nobreak >nul
  goto WAIT_SERVER
)

:OPEN_BROWSER
start "" "%URL%"
exit /b 0
