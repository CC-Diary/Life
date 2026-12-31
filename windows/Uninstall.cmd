@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
echo 卸载当前用户的 LifeOS 程序和快捷方式。保留全部个人数据。
choice /C YN /M "Uninstall LifeOS?"
if errorlevel 2 exit /b 0
call "%~dp0Install.cmd" uninstall
