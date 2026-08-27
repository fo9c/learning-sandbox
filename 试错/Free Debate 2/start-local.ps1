$ErrorActionPreference = "Stop"

Set-Location -LiteralPath $PSScriptRoot

Write-Host "Free Debate local preview is starting..."
Write-Host "Open this address in your browser:"
Write-Host "http://127.0.0.1:4173/"
Write-Host ""
Write-Host "Keep this window open while previewing. Press Ctrl+C to stop."

python -m http.server 4173 --bind 127.0.0.1
