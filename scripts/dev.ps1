param(
  [int]$Port = 3000
)

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$stopScript = Join-Path $scriptRoot "stop-dev.ps1"
& powershell -NoProfile -ExecutionPolicy Bypass -File $stopScript -Port $Port
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

$nextBin = Join-Path $scriptRoot "..\node_modules\next\dist\bin\next"
Write-Output "Starting JobPilot AI on http://localhost:$Port"
& node $nextBin dev --hostname 127.0.0.1 --port $Port
exit $LASTEXITCODE
