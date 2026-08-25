$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $ProjectRoot '.venv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $Python)) {
    python -m venv (Join-Path $ProjectRoot '.venv')
}

& $Python -m pip install --upgrade pip
& $Python -m pip install -r (Join-Path $ProjectRoot 'requirements.txt')
& $Python -m playwright install chromium

Push-Location (Join-Path $ProjectRoot 'frontend')
try {
    pnpm install --ignore-scripts
    node '.\node_modules\typescript\bin\tsc' -b --force
    node '.\node_modules\vite\bin\vite.js' build --configLoader runner
} finally {
    Pop-Location
}

Write-Host 'Setup complete. Run scripts\start.ps1.' -ForegroundColor Green
