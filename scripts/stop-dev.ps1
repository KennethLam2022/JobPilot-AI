param(
  [int]$Port = 3000
)

$listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -eq 0) {
  Write-Output "JobPilot AI is not listening on port $Port."
  exit 0
}

$processIds = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
foreach ($processId in $processIds) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId" -ErrorAction SilentlyContinue
  $isJobPilotNext = $process -and $process.Name -eq "node.exe" -and $process.CommandLine -match "JobPilot-AI" -and $process.CommandLine -match "next"

  if (-not $isJobPilotNext) {
    Write-Error "Port $Port is used by a process that is not a JobPilot AI Next server (PID $processId). It was not stopped."
    exit 1
  }

  Stop-Process -Id $processId -Force
  Write-Output "Stopped JobPilot AI Next server (PID $processId) on port $Port."
}
