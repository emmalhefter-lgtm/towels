@echo off
title Returns Desk
cd /d "%~dp0"
echo.
echo   Starting the Returns Desk...
echo   Leave this window open while you work.
echo.
node server.js
pause
