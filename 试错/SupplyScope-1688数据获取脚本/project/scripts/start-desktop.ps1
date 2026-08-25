$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $ProjectRoot '.venv\Scripts\python.exe'
$Frontend = Join-Path $ProjectRoot 'frontend\dist\index.html'

if (-not (Test-Path -LiteralPath $Python)) { throw 'Missing .venv. Run scripts\setup.ps1 first.' }
if (-not (Test-Path -LiteralPath $Frontend)) { throw 'Missing frontend build. Run scripts\setup.ps1 first.' }

Push-Location (Join-Path $ProjectRoot 'backend')
try {
    & $Python -m app.desktop
} finally {
    Pop-Location
}
