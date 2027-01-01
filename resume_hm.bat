@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".venv-ai\Scripts\python.exe" (
 echo Run install_ai.bat first.
 pause
 exit /b 1
)
set "PYTHONUTF8=1"
echo Checking catalog in "%CD%"
".venv-ai\Scripts\python.exe" -u check_catalog.py
if not errorlevel 1 goto done
echo Resuming import of up to 90 products. Do not run another importer at the same time.
".venv-ai\Scripts\python.exe" -u check_catalog.py --resume
if errorlevel 1 (
 echo Import or verification failed. Please share the last error lines.
 pause
 exit /b 1
)
:done
echo Catalog verified.
pause
