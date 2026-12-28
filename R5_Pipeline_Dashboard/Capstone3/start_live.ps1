param([switch]$WithSite)

# Capstone 3 - keep the live dashboard backend running (port 5055).
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\start_live.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\start_live.ps1 -WithSite   # also start static site on :8765
# Note: run_digital_twin.py needs port 5055 free. Stop this backend before running it:
#   Get-NetTCPConnection -LocalPort 5055 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$siteRoot = Split-Path -Parent $root

function Test-PortInUse([int]$Port) {
  $conns = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq $Port }
  return [bool]$conns
}

if (-not (Test-PortInUse 5055)) {
  $py = (Get-Command python -ErrorAction Stop).Source
  $outLog = Join-Path $root 'runtime\dashboard_manual.out.log'
  $errLog = Join-Path $root 'runtime\dashboard_manual.err.log'
  Start-Process -FilePath $py -ArgumentList 'scripts\dashboard_server.py', '--port', '5055' `
    -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null
  Start-Sleep -Seconds 2
}

if ($WithSite -and -not (Test-PortInUse 8765)) {
  Start-Process -FilePath 'powershell.exe' `
    -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $siteRoot 'serve.ps1'), '-Port', '8765' `
    -WindowStyle Hidden | Out-Null
  Start-Sleep -Seconds 1
}

$code = (& curl.exe -s -o NUL -w "%{http_code}" --max-time 5 http://127.0.0.1:5055/api/health)
if ($LASTEXITCODE -eq 0 -and "$code".Trim() -eq '200') {
  Write-Host "[OK] live backend  : http://127.0.0.1:5055/   (health HTTP 200)"
  Write-Host "     dashboard     : http://127.0.0.1:5055/"
  Write-Host "     NEXUS site    : http://127.0.0.1:5055/site/"
  if ($WithSite) { Write-Host "     static site   : http://localhost:8765/" }
} else {
  Write-Host "[FAIL] 5055 not reachable (health HTTP '$code'). Check runtime\dashboard_manual.err.log"
  exit 1
}
