$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $ProjectRoot '.venv\Scripts\python.exe'
$Frontend = Join-Path $ProjectRoot 'frontend\dist\index.html'
$RuntimeDir = Join-Path $ProjectRoot 'data\runtime'

if (-not (Test-Path -LiteralPath $Python)) { throw 'Missing .venv. Run scripts\setup.ps1 first.' }
if (-not (Test-Path -LiteralPath $Frontend)) { throw 'Missing frontend build. Run scripts\setup.ps1 first.' }
New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null

$Api = Start-Process -FilePath $Python -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory (Join-Path $ProjectRoot 'backend') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $RuntimeDir 'api.log') -RedirectStandardError (Join-Path $RuntimeDir 'api-error.log') -PassThru
$Worker = Start-Process -FilePath $Python -ArgumentList '-m','app.worker' -WorkingDirectory (Join-Path $ProjectRoot 'backend') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $RuntimeDir 'worker.log') -RedirectStandardError (Join-Path $RuntimeDir 'worker-error.log') -PassThru

Set-Content -LiteralPath (Join-Path $RuntimeDir 'api.pid') -Value $Api.Id
Set-Content -LiteralPath (Join-Path $RuntimeDir 'worker.pid') -Value $Worker.Id
Write-Host 'SupplyScope started: http://127.0.0.1:8000' -ForegroundColor Green
Write-Host 'Logs: data\runtime'
