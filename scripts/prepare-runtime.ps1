$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location -LiteralPath $root
New-Item -ItemType Directory -Force -Path downloads,runtime | Out-Null
foreach ($item in (Get-Content config/downloads.json -Raw | ConvertFrom-Json)) {
    $archive = Join-Path "$root/downloads" $item.file
    if (!(Test-Path -LiteralPath $archive)) { Invoke-WebRequest -Uri $item.url -OutFile $archive }
    if ((Get-FileHash -LiteralPath $archive).Hash -ne $item.sha256) { throw "Checksum mismatch: $archive (a new release? check it, then update its sha256 in config/downloads.json)" }
    $destination = Join-Path "$root/runtime" $item.destination
    if (!(Test-Path -LiteralPath $destination)) { Expand-Archive -LiteralPath $archive -DestinationPath $destination }
}
$node = "$root/runtime/node/node-v24.20.0-win-x64/node.exe"
& $node scripts/patch-upstream.mjs
if ($LASTEXITCODE) { throw 'Source patching failed' }
if (!(Test-Path runtime/yarn/package/bin/yarn.js)) {
    Invoke-WebRequest 'https://registry.npmjs.org/@yarnpkg/cli-dist/-/cli-dist-4.18.0.tgz' -OutFile downloads/yarn.tgz
    New-Item -ItemType Directory -Force runtime/yarn | Out-Null
    # the hash prepare-runtime.sh checks too
    if ((Get-FileHash downloads/yarn.tgz).Hash -ne '606E7E2DFC8BCC24E1B3A70A1043288A271AD2CC71CF42248FADC25F5938A497') { throw 'Checksum mismatch: downloads/yarn.tgz' }
    tar -xf downloads/yarn.tgz -C runtime/yarn
}
$env:PATH = "$root/runtime/node/node-v24.20.0-win-x64;$env:PATH"
Push-Location upstream
try { & $node ../runtime/yarn/package/bin/yarn.js install; if ($LASTEXITCODE) { throw 'Yarn native build failed' } } finally { Pop-Location }
& $node runtime/node/node-v24.20.0-win-x64/node_modules/npm/bin/npm-cli.js ci
if ($LASTEXITCODE) { throw 'Desktop dependencies failed' }
& $node node_modules/electron/install.js
if ($LASTEXITCODE) { throw 'Electron download failed' }
& $node scripts/prepare-tex.mjs
if ($LASTEXITCODE) { throw 'TeX preparation failed' }
