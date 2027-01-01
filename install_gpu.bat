@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "BASE=.venv-ai\Scripts\python.exe"
set "PY=.venv-vton\Scripts\python.exe"
if not exist "%BASE%" (
 echo Run install_ai.bat first.
 goto fail
)
echo Wearly local CatVTON - non-commercial use only. See GPU-README.md
echo Downloads about 2.3 GB of model weights from Hugging Face.
"%BASE%" -c "import torch; assert torch.cuda.is_available(); print(torch.cuda.get_device_name(),torch.cuda.mem_get_info())" || goto fail
if not exist "%PY%" (
 "%BASE%" -m venv .venv-vton || goto fail
)
"%PY%" -m pip install "diffusers==0.35.2" "huggingface-hub==0.36.0" "numpy==2.2.6" "safetensors>=0.5,<1" pillow || goto fail
"%PY%" -u gpu_fit.py --setup || goto fail
echo CUDA smoke test passed. Run setup_mask.bat next.
pause
exit /b 0
:fail
echo GPU setup incomplete. The previous start.bat still works.
pause
exit /b 1
