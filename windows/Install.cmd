@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "NODE_EXE="
for %%N in (node.exe) do if not "%%~$PATH:N"=="" call :checkNode "%%~$PATH:N"
if not defined NODE_EXE call :checkNode "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE_EXE goto missing
set "ACTION=install"
if /i "%~1"=="uninstall" set "ACTION=uninstall"
"%NODE_EXE%" setup.mjs %ACTION%
if errorlevel 1 goto failed
popd
pause
exit /b 0
:checkNode
if not exist "%~1" exit /b 0
"%~1" -e "var v=process.versions.node.split('.').map(Number);process.exit(v[0]>24||(v[0]===24&&v[1]>=2)?0:1)" >nul 2>&1
if not errorlevel 1 set "NODE_EXE=%~1"
exit /b 0
:missing
echo LifeOS 需要 Node.js 24.2 或更新版本。请从 https://nodejs.org/ 安装后重试。
:failed
popd
pause
exit /b 1
