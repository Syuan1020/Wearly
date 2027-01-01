@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "PYTHONUTF8=1"
echo Add missing shoes from https://huggingface.co/datasets/ashraq/fashion-product-images-small
echo About 136 MB for the first file. Close any other importer first.
choice /C YN /M "Continue"
if errorlevel 2 exit /b
".venv-ai\Scripts\python.exe" -u fill_shoes.py
if errorlevel 1 echo Verification incomplete. Check the errors above.
pause
