$ErrorActionPreference = 'Stop'
$app = (Resolve-Path (Join-Path $PSScriptRoot '..\desktop-app')).Path
$exe = Join-Path $app 'NEXUS GEARWORKS.exe'
if (-not (Test-Path $exe)) { throw "App not built yet. Run build-desktop.ps1 first." }

# Keep the shortcut inside the project folder (no project files on the Desktop).
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$shell = New-Object -ComObject WScript.Shell
$lnkPath = Join-Path $projectRoot 'NEXUS GEARWORKS 数字孪生车间.lnk'
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = $exe
$lnk.WorkingDirectory = $app
$lnk.IconLocation = (Join-Path $app 'app.ico') + ',0'
$lnk.Description = 'NEXUS GEARWORKS 精密齿轮数字孪生车间'
$lnk.Save()
Write-Output ("Shortcut created: " + $lnkPath)
