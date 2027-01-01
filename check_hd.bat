@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
echo Offline CatVTON GPU check - synthetic input, 768x1024, 32 steps.
".venv-vton\Scripts\python.exe" -u gpu_fit.py --verify-hd
if errorlevel 1 (
 echo HD check failed. Try 576x768 or 480x640 in Wearly. See gpu_hd_status.json.
 pause
 exit /b 1
)
echo 768x1024 GPU check passed. Starting Wearly.
call start.bat
