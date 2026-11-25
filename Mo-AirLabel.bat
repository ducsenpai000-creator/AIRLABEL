@echo off
rem Mo AirLabel tren may nay: may chu cuc bo (luu thang o D, chay model .pt bang GPU) + trinh duyet.
start "May chu AirLabel" "%~dp0chay_may_chu.bat" 8765
timeout /t 4 /nobreak >nul
start "" "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" "http://127.0.0.1:8765/BanGanNhan/airlabel.html"
