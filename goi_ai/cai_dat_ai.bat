@echo off
rem ============================================================================
rem  Cai goi AI cho AirLabel (SAM, U-Net ve san, train YOLO) tren may co GPU NVIDIA.
rem  Tao moi truong Python rieng o goi_ai\venv; may chu AirLabel tu tim thay no.
rem  Can: Python 3.10 - 3.12 (python.org), Internet khi cai, khoang 6 GB o dia.
rem  Huong dan day du: goi_ai\HUONG_DAN.txt
rem ============================================================================
setlocal
chcp 65001 >nul
cd /d "%~dp0"

set PY=
for %%V in (3.12 3.11 3.10) do (
  if not defined PY ( py -%%V -c "import sys" >nul 2>&1 && set PY=py -%%V )
)
if not defined PY ( python -c "import sys; assert (3,10) <= sys.version_info[:2] <= (3,12)" >nul 2>&1 && set PY=python )
if not defined PY (
  echo [LOI] Khong thay Python 3.10 - 3.12. Cai tu https://www.python.org/downloads/ ^(nho tick "Add to PATH"^) roi chay lai.
  pause & exit /b 1
)
echo Dung Python: %PY%

if not exist venv\Scripts\python.exe (
  echo Tao moi truong venv...
  %PY% -m venv venv || ( echo [LOI] Khong tao duoc venv & pause & exit /b 1 )
)
set VPY=%~dp0venv\Scripts\python.exe
"%VPY%" -m pip install --upgrade pip

rem Chon ban torch theo GPU: co NVIDIA -> CUDA 12.8 (chay duoc ca RTX 30xx/40xx/50xx, can driver 570 tro len); khong co -> CPU
set TORCH_URL=https://download.pytorch.org/whl/cpu
where nvidia-smi >nul 2>&1 && set TORCH_URL=https://download.pytorch.org/whl/cu128
echo Cai torch tu %TORCH_URL% ...
"%VPY%" -m pip install torch==2.7.1 torchvision==0.22.1 --index-url %TORCH_URL% || ( echo [LOI] Cai torch that bai & pause & exit /b 1 )
"%VPY%" -m pip install -r yeu_cau_ai.txt || ( echo [LOI] Cai thu vien that bai & pause & exit /b 1 )

echo.
"%VPY%" kiem_tra_ai.py
echo.
echo Xong. Mo AirLabel bang BanGanNhan\Mo-AirLabel.bat (hoac Mo-AirLabel-LAN.bat), vao tab Model -^> "AI ve san".
pause
