@echo off
rem Chay may chu Ban Gan Nhan bang Python cua OSGeo4W. Mo-Du-An.bat goi file nay.
title May chu Ban Gan Nhan - dong cua so nay de tat
call "%~dp0..\bin\o4w_env.bat"
python "%~dp0may_chu.py" %*
echo.
echo May chu da dung. Bam phim bat ky de dong cua so.
pause >nul
