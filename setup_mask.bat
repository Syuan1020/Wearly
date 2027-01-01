@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
echo Checking CatVTON offline. The last real try-on record is preserved.
".venv-vton\Scripts\python.exe" -u gpu_fit.py --verify
if errorlevel 1 (
 echo GPU verification failed. See gpu_verify_status.json
 pause
 exit /b 1
)
echo Downloading SegFormer clothing model from Hugging Face, about 110 MB.
".venv-ai\Scripts\python.exe" -u clothing_mask.py
if errorlevel 1 (
 echo Automatic mask setup failed. Manual selection remains available.
 pause
 exit /b 1
)
call start.bat
