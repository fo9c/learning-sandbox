@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo 尚未安装运行依赖，请先双击“安装依赖.bat”。
    pause
    exit /b 1
)

".venv\Scripts\python.exe" download_default_model.py
if errorlevel 1 (
    echo 模型下载失败，请检查网络或代理设置后重试。
    pause
    exit /b 1
)

echo 默认模型下载完成。
pause
