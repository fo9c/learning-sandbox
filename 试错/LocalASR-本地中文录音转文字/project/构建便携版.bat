@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist ".build-venv\Scripts\python.exe" (
    where py >nul 2>nul
    if errorlevel 1 (
        echo 未找到标准版 Python。构建 EXE 需要 Python 3.10 或 3.11。
        pause
        exit /b 1
    )
    py -3.10 -m venv .build-venv
    if errorlevel 1 (
        echo 无法创建 Python 3.10 打包环境。
        pause
        exit /b 1
    )
)

echo 正在安装打包工具……
".build-venv\Scripts\python.exe" -m pip install -r requirements-build.txt
if errorlevel 1 goto failed

if not exist "models" (
    echo 尚未下载默认模型，请先双击“下载默认模型.bat”。
    pause
    exit /b 1
)

echo 正在构建 Windows 便携版，请稍候……
".build-venv\Scripts\python.exe" build_portable.py
if errorlevel 1 goto failed

echo.
echo 构建完成，ZIP 文件位于 release 目录。
pause
exit /b 0

:failed
echo.
echo 构建失败，请查看上方错误信息。
pause
exit /b 1
