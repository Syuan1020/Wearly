@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv-ai\Scripts\python.exe"
if not exist "%PY%" goto fail
"%PY%" -m pip install onnxruntime==1.32.0 || goto fail
"%PY%" studio.py || goto fail
echo Local cutout ready. Restart Wearly with start.bat.
pause
exit /b 0
:fail
echo Setup failed. Keep the window open to check the error.
pause
exit /b 1
