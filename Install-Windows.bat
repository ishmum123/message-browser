@echo off
setlocal
cd /d "%~dp0"

set "NODE_BIN="
where node >nul 2>&1
if %ERRORLEVEL%==0 (
  set "NODE_BIN=node"
) else if exist "%ProgramFiles%\nodejs\node.exe" (
  set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
) else if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
  set "NODE_BIN=%LOCALAPPDATA%\Programs\nodejs\node.exe"
)

if "%NODE_BIN%"=="" (
  echo.
  echo ============================================================
  echo   Node.js is needed before we can finish setup
  echo ============================================================
  echo.
  echo Message Browser needs Node.js ^(free, takes about 1 minute^).
  echo.
  echo 1. Open this link in your browser and install the LTS version:
  echo    https://nodejs.org
  echo.
  echo 2. After Node.js finishes installing, double-click
  echo    Install-Windows.bat again.
  echo.
  pause
  exit /b 1
)

if exist "setup-agy.mjs" (
  set "SETUP_SCRIPT=setup-agy.mjs"
) else if exist "scripts\setup-agy.mjs" (
  set "SETUP_SCRIPT=scripts\setup-agy.mjs"
) else (
  echo.
  echo Could not find setup-agy.mjs in this folder.
  echo Please make sure you unzipped the entire Message Browser folder first.
  echo.
  pause
  exit /b 1
)

"%NODE_BIN%" "%SETUP_SCRIPT%" --open-extension %*
set "STATUS=%ERRORLEVEL%"

echo.
if not "%STATUS%"=="0" (
  echo Setup hit a snag ^(exit code %STATUS%^). Please check the message above.
  echo.
)
pause
exit /b %STATUS%
