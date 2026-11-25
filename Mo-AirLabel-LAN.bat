@echo off
rem Mo AirLabel cho ca mang LAN: may khac cung mang mo http://<IP may nay>:8765/ (dia chi in trong cua so may chu).
rem Neu may chu thuong dang chay, dong cua so do truoc.
start "May chu AirLabel LAN" "%~dp0chay_may_chu.bat" 8765 --lan
timeout /t 4 /nobreak >nul
start "" "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" "http://127.0.0.1:8765/BanGanNhan/airlabel.html"
