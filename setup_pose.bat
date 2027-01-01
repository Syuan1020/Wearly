@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "BASE=.venv-ai\Scripts\python.exe"
set "PY=.venv-pose\Scripts\python.exe"
if not exist "%BASE%" goto fail
echo Wearly - photo pose. About 6 GB of model files. Allow 10 GB free.
echo Downloads SD 1.5, OpenPose ControlNet and IP-Adapter Plus from Hugging Face.
echo Review POSE.md for model links and terms. No photos are sent.
choice /C YN /M "Install and run the local CUDA smoke test"
if errorlevel 2 exit /b 0
"%BASE%" -c "import torch; assert torch.cuda.is_available(); print(torch.cuda.get_device_name())" || goto fail
if not exist "%PY%" "%BASE%" -m venv .venv-pose
if not exist "%PY%" goto fail
"%PY%" -m pip install "transformers==4.49.0" "diffusers==0.35.2" "huggingface-hub==0.36.0" "numpy==2.2.6" "safetensors>=0.5,<1" pillow psutil || goto fail
"%PY%" -m pip install --no-deps "accelerate==1.6.0" || goto fail
"%PY%" -u photo_pose.py --setup || goto fail
echo Pose CUDA test passed. Start Wearly using start.bat.
pause
exit /b 0
:fail
echo Pose setup incomplete. Check the message above. Run setup_pose.bat to resume.
pause
exit /b 1