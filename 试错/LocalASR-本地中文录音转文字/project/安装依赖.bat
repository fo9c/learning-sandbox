@echo off
chcp 65001 >nul
cd /d "%~dp0"

if exist ".venv\Scripts\python.exe" goto install

where python >nul 2>nul
if %errorlevel%==0 (
    python -m venv .venv
    goto check_venv
)

if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" (
    "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -m venv .venv
    goto check_venv
)

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 -m venv .venv
    goto check_venv
)

echo 未找到 Python 3。
echo 请先安装 Python 3.10 或更高版本，并勾选“Add Python to PATH”。
pause
exit /b 1
:check_venv
if not exist ".venv\Scripts\python.exe" (
    echo Python 虚拟环境创建失败。
    pause
    exit /b 1
)

:install
echo 正在安装本地转写依赖，首次安装需要联网，请稍候……
".venv\Scripts\python.exe" -m pip install --upgrade pip
if errorlevel 1 goto failed
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto failed

echo.
echo 安装完成。以后直接双击“启动.bat”即可。
pause
exit /b 0

:failed
echo.
echo 安装失败，请检查网络后重新运行。
pause
exit /b 1
