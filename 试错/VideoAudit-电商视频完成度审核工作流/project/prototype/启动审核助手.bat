@echo off
setlocal EnableExtensions
cd /d "%~dp0" || goto :path_error

set "APP_DIR=%CD%"
set "DEEPSEEK_MODEL=deepseek-v4-flash"
set "PORTABLE_PY=%APP_DIR%\runtime\python.exe"
set "BUNDLED_PY=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
set "PYTHON_EXE="

if not exist "%APP_DIR%\server.py" goto :server_missing

if exist "%PORTABLE_PY%" (
  set "PYTHON_EXE=%PORTABLE_PY%"
  if not defined SSL_CERT_FILE if exist "%APP_DIR%\runtime\certs\cacert.pem" set "SSL_CERT_FILE=%APP_DIR%\runtime\certs\cacert.pem"
  if not defined SSL_CERT_FILE if exist "%APP_DIR%\runtime\Lib\site-packages\certifi\cacert.pem" set "SSL_CERT_FILE=%APP_DIR%\runtime\Lib\site-packages\certifi\cacert.pem"
  goto :launch_exe
)

if exist "%BUNDLED_PY%" (
  set "PYTHON_EXE=%BUNDLED_PY%"
  goto :launch_exe
)

where py.exe >nul 2>nul
if not errorlevel 1 goto :launch_py

for /f "delims=" %%P in ('where python.exe 2^>nul') do if not defined PYTHON_EXE set "PYTHON_EXE=%%P"
if defined PYTHON_EXE goto :launch_exe

echo [ERROR] Python 3 was not found.
echo Install Python 3 or launch the project from Codex, then try again.
pause
exit /b 1

:launch_exe
"%PYTHON_EXE%" -c "import sys, cgi, ssl, PIL, numpy, docx, pypdf, lxml; raise SystemExit(0 if sys.version_info[:2] == (3, 12) else 1)" >nul 2>nul
if errorlevel 1 goto :python_error
call :before_start
if defined AUDIT_ASSISTANT_NO_BROWSER (
  "%PYTHON_EXE%" "%APP_DIR%\server.py"
) else (
  "%PYTHON_EXE%" "%APP_DIR%\server.py" --open
)
goto :server_finished

:launch_py
py -3 -c "import sys, cgi, ssl, PIL, numpy, docx, pypdf, lxml; raise SystemExit(0 if sys.version_info[:2] == (3, 12) else 1)" >nul 2>nul
if errorlevel 1 goto :python_error
call :before_start
if defined AUDIT_ASSISTANT_NO_BROWSER (
  py -3 "%APP_DIR%\server.py"
) else (
  py -3 "%APP_DIR%\server.py" --open
)
goto :server_finished

:before_start
echo.
echo Audit Assistant is starting at http://127.0.0.1:8765
if not defined DEEPSEEK_API_KEY if not exist "%APP_DIR%\.env.local" echo [INFO] DeepSeek API is not configured. Local demo mode is available.
exit /b 0

:server_finished
set "SERVER_EXIT=%ERRORLEVEL%"
if "%SERVER_EXIT%"=="0" exit /b 0
echo.
echo [ERROR] The local service exited with code %SERVER_EXIT%.
pause
exit /b %SERVER_EXIT%

:path_error
echo [ERROR] Cannot open the project directory.
pause
exit /b 1

:server_missing
echo [ERROR] server.py is missing from %APP_DIR%.
pause
exit /b 1

:python_error
echo [ERROR] Python 3.12 or a required package ^(Pillow, NumPy, python-docx, PyPDF, lxml^) is missing.
pause
exit /b 1
