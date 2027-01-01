@echo off
setlocal
cd /d "%~dp0"
title MagnetClient
echo %~dp0| findstr /I /C:"\Temp\" >nul
if not errorlevel 1 goto :tempdir
where node >nul 2>nul
if errorlevel 1 goto :nonode
if exist "node_modules\electron\dist\electron.exe" if exist "node_modules\electron\path.txt" goto :start

echo Setting up MagnetClient. This downloads about 100 MB, please wait...
if not exist "node_modules\electron\package.json" call npm.cmd install --no-audit --no-fund > setup-log.txt 2>&1
if not exist "node_modules\electron\package.json" goto :fail

rem Step 1: Electron's own installer.
node node_modules\electron\install.js >> setup-log.txt 2>&1
if exist "node_modules\electron\dist\electron.exe" goto :pathfile

rem Step 2: download the Electron zip directly, GitHub first, then a mirror.
set "EV=33.2.1"
set "EA=x64"
if /I "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "EA=arm64"
set "EZ=electron-v%EV%-win32-%EA%.zip"
echo Downloading Electron %EV% directly...
curl.exe -L --fail -o "%EZ%" "https://github.com/electron/electron/releases/download/v%EV%/%EZ%" >> setup-log.txt 2>&1
if errorlevel 1 (
  echo GitHub failed. Trying a mirror...
  curl.exe -L --fail -o "%EZ%" "https://npmmirror.com/mirrors/electron/%EV%/%EZ%" >> setup-log.txt 2>&1
)
if not exist "%EZ%" goto :fail
if not exist "node_modules\electron\dist" mkdir "node_modules\electron\dist"
"%SystemRoot%\System32\tar.exe" -xf "%EZ%" -C "node_modules\electron\dist" >> setup-log.txt 2>&1
del "%EZ%" >nul 2>nul
if not exist "node_modules\electron\dist\electron.exe" goto :fail

:pathfile
<nul set /p="electron.exe" > "node_modules\electron\path.txt"

:start
if /I "%~1"=="setup" exit /b 0
call npm.cmd start
if errorlevel 1 (
  echo.
  echo MagnetClient exited with an error. See the messages above.
  pause
)
exit /b 0

:tempdir
echo This looks like a temporary ZIP preview folder.
echo Right-click the ZIP, choose Extract All, then run run.bat from the extracted folder.
pause
exit /b 1

:nonode
echo Node.js was not found. Install the LTS version from https://nodejs.org
echo then close this window and run run.bat again.
pause
exit /b 1

:fail
echo.
echo Setup failed. Last lines of setup-log.txt:
echo ----------------------------------------
powershell -NoProfile -Command "Get-Content setup-log.txt -Tail 25"
echo ----------------------------------------
echo Full log: %~dp0setup-log.txt
pause
exit /b 1
