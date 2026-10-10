@echo off
setlocal
cd /d "%~dp0"
set "OK_RECORD_PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "OK_RECORD_PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
"%OK_RECORD_PS%" -NoLogo -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0Collect-Diagnostics.ps1"
if errorlevel 1 pause
endlocal
