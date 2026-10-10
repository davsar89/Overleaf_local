param([switch]$CheckOnly, [switch]$Apply)
$ErrorActionPreference='Stop'
if ($CheckOnly -and $Apply) { throw 'Use -CheckOnly or -Apply, not both.' }
$root=[IO.Path]::GetFullPath((Split-Path $PSScriptRoot))
# These are generated folders, never the installed app or the user's workspace.
$folders=@('downloads','staged','.dev-profile\fresh-profile',('.dev-profile\fresh-native '+[char]0xE9))
if ($Apply) {
    $active=Get-CimInstance Win32_Process | Where-Object {
        $_.ProcessId -ne $PID -and (
            $_.Name -eq 'Local Overleaf Desktop.exe' -or
            ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase))
        )
    }
    if ($active) { throw 'Close Local Overleaf Desktop and finish any builds before cleanup.' }
}
$total=0L
foreach ($relative in $folders) {
    $target=[IO.Path]::GetFullPath((Join-Path $root $relative))
    if (!$target.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw "Path escaped workspace: $target" }
    if (!(Test-Path -LiteralPath $target)) { continue }
    $item=Get-Item -LiteralPath $target -Force
    if (!$item.PSIsContainer -or $item.FullName -ne $target -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing redirected or unexpected folder: $target"
    }
    $entries=@(Get-ChildItem -LiteralPath $target -Recurse -Force)
    if ($entries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint } | Select-Object -First 1) {
        throw "Refusing folder containing links: $target"
    }
    $bytes=($entries | Where-Object { !$_.PSIsContainer } | Measure-Object Length -Sum).Sum
    $total+=$bytes
    Write-Output ('{0:N2} GiB  {1}' -f ($bytes/1GB),$target)
    if ($Apply) { Remove-Item -LiteralPath $target -Recurse -Force }
}
if ($Apply) { Write-Output ('Removed {0:N2} GiB.' -f ($total/1GB)) }
else { Write-Output ('Preview only: {0:N2} GiB. Run with -Apply to remove these folders.' -f ($total/1GB)) }
