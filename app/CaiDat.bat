@echo off
rem ============================================================================
rem  Cai AirLabel vao may: chep vao %LOCALAPPDATA%\AirLabel, tao loi tat tren Desktop va Start Menu.
rem  Du lieu (anh, nhan) nam trong %LOCALAPPDATA%\AirLabel\DuLieu va KHONG bi xoa khi cai lai / cap nhat.
rem ============================================================================
setlocal
chcp 65001 >nul
set SRC=%~dp0
set DST=%LOCALAPPDATA%\AirLabel
echo Dang cai AirLabel vao %DST% ...
if not exist "%DST%" mkdir "%DST%"
robocopy "%SRC%runtime" "%DST%\runtime" /E /NFL /NDL /NJH /NJS /NP >nul
robocopy "%SRC%app" "%DST%\app" /E /NFL /NDL /NJH /NJS /NP >nul
copy /Y "%SRC%AirLabel.pyw" "%DST%\" >nul
copy /Y "%SRC%airlabel.ico" "%DST%\" >nul
copy /Y "%SRC%HUONG_DAN.txt" "%DST%\" >nul
if not exist "%DST%\DuLieu" mkdir "%DST%\DuLieu"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s = New-Object -ComObject WScript.Shell;" ^
  "foreach ($p in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))) {" ^
  "  $l = $s.CreateShortcut((Join-Path $p 'AirLabel.lnk'));" ^
  "  $l.TargetPath = '%DST%\runtime\pythonw.exe'; $l.Arguments = '\"%DST%\AirLabel.pyw\"';" ^
  "  $l.WorkingDirectory = '%DST%'; $l.IconLocation = '%DST%\airlabel.ico'; $l.Description = 'AirLabel - gan nhan anh'; $l.Save() }"
echo.
echo Xong. Mo AirLabel bang loi tat tren Desktop hoac Start Menu.
echo Lan sau co ban moi, AirLabel se tu hoi khi mo (can Internet).
pause
