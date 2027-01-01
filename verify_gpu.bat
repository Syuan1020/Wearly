@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
echo CatVTON offline CUDA check - 384x512, 24 steps, synthetic input.
".venv-vton\Scripts\python.exe" -u gpu_fit.py --verify
if errorlevel 1 (
 echo GPU test failed. Check gpu_fit_status.json.
 pause
 exit /b 1
)
echo GPU test passed. peakMB and reservedMiB are in MiB.
call start.bat
