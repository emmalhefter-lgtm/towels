@echo off
title Returns Desk
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed on this computer yet.
  echo.
  echo   Get it here:  https://nodejs.org
  echo   Download the big green LTS button, run the installer,
  echo   click Next until it finishes, then double-click this file again.
  echo.
  pause
  exit /b 1
)

echo.
echo   Starting the Returns Desk...
echo   Leave this window open while you work. Closing it shuts the app down.
echo.
node server.js
echo.
echo   The Returns Desk has stopped.
pause
