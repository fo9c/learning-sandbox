@echo off
chcp 65001 >nul
set "PROJECT_DIR=C:\Users\fo9c\Documents\ChatGPT\数据爬取"
set "START_SCRIPT=%PROJECT_DIR%\scripts\start-desktop.ps1"

if not exist "%START_SCRIPT%" (
    echo [错误] 找不到 SupplyScope 启动文件：
    echo %START_SCRIPT%
    pause
    exit /b 1
)

start "SupplyScope" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%START_SCRIPT%"
exit /b 0
