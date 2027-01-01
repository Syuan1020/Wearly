@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if not exist ".env" copy ".env.example" ".env" >nul
set "PY=.venv-ai\Scripts\python.exe"
if exist "%PY%" goto run
set "PY=.venv\Scripts\python.exe"
if exist "%PY%" goto run
where py >nul 2>&1
if errorlevel 1 goto python
py -3.12 setup_env.py && goto run
:python
python setup_env.py || goto fail
:run
if not exist "%PY%" set "PY=.venv\bin\python.exe"
"%PY%" app.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check Python 3.12 x64 and port 8765. See README.md.
pause
exit /b 1
