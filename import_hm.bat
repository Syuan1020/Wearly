@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv-ai\Scripts\python.exe"
if not exist "%PY%" (
 echo Please run install_ai.bat first.
 goto end
)
echo H and M sample catalog - embedded photos, up to 6.3 GB cached.
echo Review source terms before use: https://huggingface.co/datasets/tomytjandra/h-and-m-fashion-caption
choice /C YN /M "Import up to 90 products"
if errorlevel 2 exit /b
"%PY%" -c "import pyarrow" || "%PY%" -m pip install pyarrow==27.0.0 || exit /b 1
call resume_hm.bat
exit /b %errorlevel%
:end
pause
