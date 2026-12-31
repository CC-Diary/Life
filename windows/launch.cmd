@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
set "LIFEOS_PERSONAL_DIR=%LOCALAPPDATA%\LifeOS\data\personal"
set "LIFEOS_STAGE_DIR=%LOCALAPPDATA%\LifeOS\data\stage"
set "LIFEOS_INSTALLED=1"
call "%~dp0..\启动LifeOS.bat"
