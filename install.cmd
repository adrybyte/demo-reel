@echo off
rem demo-reel installer for people who would rather not open a terminal.
rem Double-click this file. It runs install.ps1 next to it (or downloads it),
rem then keeps the window open so you can read the result.

setlocal
set "SCRIPT=%~dp0install.ps1"
set "TEMP_SCRIPT=%TEMP%\demo-reel-install.ps1"

where powershell >nul 2>&1
if errorlevel 1 (
  echo.
  echo   Windows PowerShell was not found.
  echo   Open PowerShell and run this instead:
  echo.
  echo     irm https://raw.githubusercontent.com/adrybyte/demo-reel/main/install.ps1 ^| iex
  echo.
  pause
  exit /b 1
)

if not exist "%SCRIPT%" (
  echo.
  echo   Downloading the installer...
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "try { Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/adrybyte/demo-reel/main/install.ps1' -OutFile '%TEMP_SCRIPT%' -UseBasicParsing } catch { exit 1 }"
  if errorlevel 1 (
    echo.
    echo   Could not download the installer. Check your connection and try again.
    echo   Manual instructions: https://github.com/adrybyte/demo-reel
    echo.
    pause
    exit /b 1
  )
  set "SCRIPT=%TEMP_SCRIPT%"
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
set "CODE=%ERRORLEVEL%"

if exist "%TEMP_SCRIPT%" del "%TEMP_SCRIPT%" >nul 2>&1

echo.
if not "%CODE%"=="0" (
  echo   The installer stopped with an error. The message above says what to do.
) else (
  echo   You can close this window.
)
echo.
pause
exit /b %CODE%
