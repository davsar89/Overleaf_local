param(
    [Parameter(Mandatory=$true)][string]$Application,
    [Parameter(Mandatory=$true)][string]$Profile,
    [string]$ProjectId
)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$env:OVERLEAF_DESKTOP_PROFILE=$Profile
$env:PATH="$env:SystemRoot\System32"
[IO.Directory]::CreateDirectory((Join-Path $Profile 'logs')) | Out-Null
Start-Process -FilePath $Application -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Profile 'logs/console-out.log') -RedirectStandardError (Join-Path $Profile 'logs/console-error.log')
$ready=$false
foreach ($attempt in 1..180) {
    try {
        $page=Invoke-WebRequest 'http://127.0.0.1:8784/project' -TimeoutSec 5
        if ($page.Headers['X-Overleaf-Runtime'] -eq 'native-windows') { $ready=$true;break }
    } catch { }
    Start-Sleep -Seconds 1
}
if (!$ready) { throw "Application did not become ready; see $Profile\logs" }
$node=Join-Path (Split-Path $Application) 'resources/server/runtime/node/node-v24.20.0-win-x64/node.exe'
Push-Location $root
try {
    if ($ProjectId) { & $node scripts/check-existing.mjs $ProjectId }
    else { & $node scripts/check.mjs }
    if ($LASTEXITCODE) { throw 'Installed application check failed' }
} finally { Pop-Location }
Write-Output "Application is still running. Close it normally, or run scripts/stop.mjs with OVERLEAF_DESKTOP_PROFILE=$Profile."
