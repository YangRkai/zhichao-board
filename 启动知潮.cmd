@echo off
setlocal
cd /d "%~dp0"
node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>24 || a===24 && b>=9 ? 0 : 1)"
if errorlevel 1 (
  echo Install Node.js 24.9 or newer from https://nodejs.org/ and restart.
  pause
  exit /b 1
)
node server.mjs --open
if errorlevel 1 pause
