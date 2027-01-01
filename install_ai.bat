@echo off
setlocal
set "PYTHONUTF8=1"
cd /d "%~dp0"
if not exist ".env" copy ".env.example" ".env" >nul
if exist ".venv-ai\Scripts\python.exe" goto packages
for %%V in (312) do (
  if exist "%LocalAppData%\Programs\Python\Python%%V\python.exe" (
    "%LocalAppData%\Programs\Python\Python%%V\python.exe" -m venv .venv-ai
    if not errorlevel 1 goto packages
  )
)
for %%V in (3.12) do (
  py -%%V -m venv .venv-ai
  if not errorlevel 1 goto packages
)
python -c "import sysconfig,sys;assert sysconfig.get_platform()=='win-amd64' and sys.version_info[:2]==(3,12)" || goto needpython
python -m venv .venv-ai || goto failed
:packages
set "PY=.venv-ai\Scripts\python.exe"
"%PY%" -c "import sys;assert sys.version_info[:2]==(3,12)" || goto needpython
"%PY%" -m pip install --upgrade pip || goto failed
"%PY%" -m pip install torch==2.12.1 torchvision==0.27.1 --index-url https://download.pytorch.org/whl/cu126 || goto failed
"%PY%" -m pip install open-clip-torch==3.3.0 pillow==13.0.0 huggingface-hub==2.9.0 numpy==2.5.5 || goto failed
"%PY%" -m pip check || goto failed
"%PY%" test_app.py || goto failed
"%PY%" vision.py || goto failed
echo Ready. Restart Wearly with start.bat.
pause
exit /b 0
:needpython
echo Install Windows x64 Python 3.12 from python.org, then run this file again.
:failed
echo AI setup incomplete. Check network and errors above.
pause
exit /b 1
