@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing camera-gateway dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  echo ERROR: .env file not found in %cd%
  echo Copy .env.example to .env and set a strong GATEWAY_TOKEN first.
  echo Example token generator:
  echo   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  pause
  exit /b 1
)

echo Starting AttendEdge ESP32-CAM Gateway...
node server.js
pause
