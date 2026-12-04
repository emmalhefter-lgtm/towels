@echo off
setlocal
title ASCII Player
cd /d "%~dp0"

rem ---- find Python ---------------------------------------------------------
set "PY="
py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY (
  python --version >nul 2>nul && set "PY=python"
)
if not defined PY goto nopython

rem ---- first run only: install OpenCV and numpy ----------------------------
%PY% -c "import cv2, numpy" >nul 2>nul
if not errorlevel 1 goto pickvideo
echo.
echo   First run: installing OpenCV and numpy. This takes a minute...
echo.
%PY% -m pip install -r requirements.txt
if errorlevel 1 goto pipfailed

rem ---- which video? ---------------------------------------------------------
:pickvideo
set "VIDEO=%~1"
if defined VIDEO goto play
echo.
echo   Press Enter to watch the flower demo.
echo   Or drag a video file into this window and press Enter.
echo   Or type 0 and press Enter to use your webcam.
echo.
set /p "VIDEO=  Video: "
if not defined VIDEO set "VIDEO=demo\flowers.mp4"
set "VIDEO=%VIDEO:"=%"

:play
%PY% ascii_player.py "%VIDEO%"
if errorlevel 1 pause
goto end

:nopython
echo.
echo   Python is not installed on this computer yet.
echo.
echo   Get it here:  https://www.python.org/downloads/
echo   Click the big yellow Download button and run the installer.
echo   On the first screen, tick "Add python.exe to PATH".
echo   Then double-click this file again.
echo.
pause
exit /b 1

:pipfailed
echo.
echo   Could not install OpenCV. Check the internet connection and try again,
echo   or type this yourself:   %PY% -m pip install opencv-python numpy
echo.
pause
exit /b 1

:end
endlocal
