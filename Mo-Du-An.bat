@echo off
rem Mo Ban Gan Nhan o che do du an: anh + nhan tu nap, Ctrl+S luu thang xuong o dia.
rem Dung: bam dup (mac dinh du an GanThu_SAM) hoac: Mo-Du-An.bat GanThu_5anh
set DU_AN=%~1
if "%DU_AN%"=="" set DU_AN=GanThu_SAM
start "May chu Ban Gan Nhan" "%~dp0chay_may_chu.bat" 8765
timeout /t 4 /nobreak >nul
start "" "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" "http://127.0.0.1:8765/BanGanNhan/ban-gan-nhan.html?du_an=%DU_AN%"
