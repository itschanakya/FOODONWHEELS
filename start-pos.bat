@echo off
title FrostByte POS - Food on Wheels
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

echo Starting SQLite API server on http://127.0.0.1:4000 ...
start "FrostByte SQLite API" /min cmd /c "node server/index.mjs"

echo Starting FrostByte POS on http://127.0.0.1:5173 ...
call npm run dev -- --port 5173 --open

if errorlevel 1 (
  echo.
  echo Server stopped with an error.
  pause
)
