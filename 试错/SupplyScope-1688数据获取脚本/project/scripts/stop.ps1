$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RuntimeDir = Join-Path $ProjectRoot 'data\runtime'

foreach ($Name in @('api', 'worker')) {
    $PidFile = Join-Path $RuntimeDir "$Name.pid"
    if (Test-Path -LiteralPath $PidFile) {
        $ProcessId = [int](Get-Content -LiteralPath $PidFile)
        Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $PidFile -Force
    }
}
Write-Host 'SupplyScope stopped.' -ForegroundColor Green
