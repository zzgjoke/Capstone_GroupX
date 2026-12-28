param(
  [switch]$Stop,
  [switch]$NoOpen,
  [int]$Port = 5055
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$capRoot = Join-Path $root 'Capstone3'
$script = Join-Path $capRoot 'scripts\dashboard_server.py'
$runtime = Join-Path $capRoot 'runtime'
$stopFile = Join-Path $runtime '.launcher-dashboard.stop'
$url = "http://127.0.0.1:$Port/"

function Test-Health([int]$p) {
  try {
    $r = Invoke-RestMethod -Uri "http://127.0.0.1:$p/api/health" -TimeoutSec 1 -ErrorAction Stop
    return ($r.service -eq 'capstone3-dashboard')
  } catch { return $false }
}

function Get-BackendProcess([int]$p) {
  try {
    $conn = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction Stop | Select-Object -First 1
    if (-not $conn) { return $null }
    $proc = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $conn.OwningProcess) -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -like '*dashboard_server.py*') { return $proc }
  } catch { }
  return $null
}

if ($Stop) {
  New-Item -ItemType Directory -Force $runtime | Out-Null
  Set-Content -LiteralPath $stopFile -Value 'stop' -Encoding ASCII
  for ($i = 0; $i -lt 16; $i++) {
    Start-Sleep -Milliseconds 250
    if (-not (Test-Health $Port)) { break }
  }
  if (Test-Health $Port) {
    $proc = Get-BackendProcess $Port
    if ($proc) {
      Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 400
    }
  }
  Remove-Item -LiteralPath $stopFile -Force -ErrorAction SilentlyContinue
  if (Test-Health $Port) {
    Write-Host "端口 $Port 仍被其它服务占用，未强制结束。"
    exit 1
  }
  Write-Host "实时调度大屏后端已停止。"
  exit 0
}

if (-not (Test-Path -LiteralPath $script)) {
  Write-Host "未找到后端脚本：$script"
  exit 1
}

if (Test-Health $Port) {
  Write-Host "实时调度大屏后端已在线：$url"
  if (-not $NoOpen) { Start-Process $url }
  exit 0
}

# 查找可用的 Python 3（优先 pythonw，避免弹出控制台窗口）
$candidates = New-Object System.Collections.Generic.List[string]
if ($env:NEXUS_PYTHON) { $candidates.Add($env:NEXUS_PYTHON) }
foreach ($name in @('pythonw.exe', 'python.exe')) {
  Get-Command $name -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Source) { $candidates.Add($_.Source) }
  }
}
$searchRoots = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Python'),
  $env:ProgramFiles,
  ${env:ProgramFiles(x86)}
)
foreach ($base in $searchRoots) {
  if (-not $base -or -not (Test-Path -LiteralPath $base)) { continue }
  Get-ChildItem -LiteralPath $base -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | ForEach-Object {
      foreach ($name in @('pythonw.exe', 'python.exe')) {
        $p = Join-Path $_.FullName $name
        if (Test-Path -LiteralPath $p) { $candidates.Add($p) }
      }
    }
}

$python = $null
$seen = @{}
foreach ($cand in $candidates) {
  if (-not $cand) { continue }
  $key = $cand.ToLowerInvariant()
  if ($seen.ContainsKey($key)) { continue }
  $seen[$key] = $true
  if (-not (Test-Path -LiteralPath $cand)) { continue }
  & $cand -c "import flask" 2>$null
  if ($LASTEXITCODE -eq 0) { $python = $cand; break }
}

if (-not $python) {
  Write-Host '未找到安装 flask 的 Python 3，无法启动实时调度大屏后端。'
  Write-Host '请安装 Python 3 并执行：python -m pip install -r Capstone3\requirements.txt'
  exit 1
}

New-Item -ItemType Directory -Force $runtime | Out-Null
Remove-Item -LiteralPath $stopFile -Force -ErrorAction SilentlyContinue
$quotedScript = '"' + $script + '"'
$quotedStop = '"' + $stopFile + '"'
$argList = @('-X', 'utf8', $quotedScript, '--host', '127.0.0.1', '--port', $Port, '--stop-file', $quotedStop)
Start-Process -FilePath $python -ArgumentList $argList -WorkingDirectory $capRoot -WindowStyle Hidden

$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 250
  if (Test-Health $Port) { $ok = $true; break }
}
if (-not $ok) {
  Write-Host '实时调度大屏后端启动失败：请检查 Python / flask 环境，或手动运行 Capstone3\scripts\dashboard_server.py。'
  exit 1
}
Write-Host "实时调度大屏后端已启动：$url"
if (-not $NoOpen) { Start-Process $url }
