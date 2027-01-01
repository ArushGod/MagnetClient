@echo off
setlocal
cd /d "%~dp0"
title MagnetClient - building the installer
echo Step 1/3: checking Electron...
call run.bat setup || goto :fail
echo Step 2/3: installing the packaging tool...
call npm.cmd install --no-save --no-audit --no-fund electron-builder@25.1.8 || goto :fail
if not exist "node_modules\electron\dist\electron.exe" call run.bat setup || goto :fail
echo Step 3/3: building. This takes a few minutes the first time...
call npx.cmd electron-builder --win || goto :fail
echo.
echo Done. Your files are in the dist folder:
echo   MagnetClient-Setup.exe     installs MagnetClient, adds a Desktop and Start Menu shortcut, and opens it
echo   MagnetClient-Portable.exe  single file that opens the launcher without installing
start "" "%~dp0dist"
pause
exit /b 0
:fail
echo.
echo Build failed. Scroll up for the error. If you see "Cannot create symbolic link",
echo right-click build.bat and choose Run as administrator, or turn on Developer Mode in Windows Settings.
pause
exit /b 1
