// BROKEN: installers built by this script do not work (0.2.15, 2026-12-04). See AGENTS.md:
// build the Windows installer on Windows only, with `npm run dist`. Kept for reference only.
throw new Error(
  'Disabled: a Windows installer built on Linux (Wine) is broken (0.2.15). ' +
    'Build it on Windows only, with `npm run dist`. See AGENTS.md.'
)
// Builds the Windows NSIS installer on Linux (via Wine) by reusing the Windows
// runtime/ and win32-x64 native Yarn addons from a previous Windows release.
// Valid whenever JS/TS/config/scripts changed without adding new native deps or TeX packages.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const donorUrl =
  process.env.WIN_DONOR_URL ||
  'https://github.com/davsar89/Overleaf_local/releases/download/v0.2.10/Local-Overleaf-Desktop-Setup-0.2.10.exe'
const donorDir = path.join(root, '.win-donor')
const donorServer = path.join(donorDir, 'server')
const donorExe = path.join(donorDir, path.basename(donorUrl))
const stage = path.join(root, 'staged/server')

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts })
  if (res.error) throw res.error
  if (res.status !== 0) process.exit(res.status || 1)
}

function ensureDonor() {
  if (
    fs.existsSync(path.join(donorServer, 'runtime/node')) &&
    fs.existsSync(path.join(donorServer, 'upstream/.yarn/unplugged'))
  ) {
    return
  }
  fs.mkdirSync(donorDir, { recursive: true })
  if (!fs.existsSync(donorExe)) {
    console.log(`Downloading Windows donor installer: ${donorUrl}`)
    run('curl', ['-fL', '--progress-bar', '-o', `${donorExe}.part`, donorUrl])
    fs.renameSync(`${donorExe}.part`, donorExe)
  }

  const tmpExtract = path.join(donorDir, 'tmp-extract')
  fs.rmSync(tmpExtract, { recursive: true, force: true })
  fs.mkdirSync(tmpExtract, { recursive: true })

  // Extract embedded $PLUGINSDIR/app-64.zip from the NSIS installer
  const win7z = path.join(root, 'node_modules/electron-winstaller/vendor/7z-x64.exe')
  const has7z = spawnSync('which', ['7z']).status === 0
  if (has7z) {
    run('7z', ['x', '-y', `-o${tmpExtract}`, donorExe, '$PLUGINSDIR/app-64.zip'])
  } else {
    const winOut = `Z:${tmpExtract.replaceAll('/', '\\')}`
    const winExe = `Z:${donorExe.replaceAll('/', '\\')}`
    run('wine', [win7z, 'x', '-y', `-o${winOut}`, winExe, '$PLUGINSDIR/app-64.zip'])
  }

  const appZip = path.join(tmpExtract, '$PLUGINSDIR/app-64.zip')
  if (!fs.existsSync(appZip)) {
    throw new Error(`Could not find $PLUGINSDIR/app-64.zip inside ${donorExe}`)
  }

  console.log('Extracting Windows runtime and win32-x64 native addons...')
  run('unzip', [
    '-q',
    appZip,
    'resources/server/runtime/*',
    'resources/server/upstream/.yarn/unplugged/*',
    'resources/server/upstream/.pnp.*',
    '-d',
    tmpExtract,
  ])

  fs.rmSync(donorServer, { recursive: true, force: true })
  fs.renameSync(path.join(tmpExtract, 'resources/server'), donorServer)
  fs.rmSync(tmpExtract, { recursive: true, force: true })
  console.log(`Cached Windows donor assets in ${donorServer}`)
}

ensureDonor()

// Stage fresh JS/frontend/backend/config/scripts/source bundle, then swap in Windows runtime & native addons
run(process.execPath, [path.join(root, 'scripts/stage.mjs')])

for (const rel of [
  'runtime',
  'upstream/.yarn/unplugged',
  'upstream/.pnp.cjs',
  'upstream/.pnp.loader.mjs',
  'upstream/.pnp.data.json',
]) {
  const src = path.join(donorServer, rel)
  const dst = path.join(stage, rel)
  if (!fs.existsSync(src)) continue
  fs.rmSync(dst, { recursive: true, force: true })
  fs.cpSync(src, dst, { recursive: true, verbatimSymlinks: true })
}

// Enforce NSIS 260-char MAX_PATH check (same as stage.mjs on win32)
const installed = `C:\\Users\\${'u'.repeat(20)}\\AppData\\Local\\Programs\\Local Overleaf Desktop\\resources\\server`
for (const file of fs.readdirSync(stage, { recursive: true })) {
  const full = `${installed}\\${String(file).replaceAll('/', '\\')}`
  if (full.length >= 260) {
    throw new Error(`Installer path is too long (${full.length}): ${file}`)
  }
}

for (const ext of ['zip', '7z']) {
  fs.rmSync(
    path.join(root, 'dist', `${pkg.name}-${pkg.version}-x64.nsis.${ext}`),
    { force: true }
  )
}

run(
  process.execPath,
  [path.join(root, 'node_modules/electron-builder/cli.js'), '--win', 'nsis'],
  { env: { ...process.env, ELECTRON_BUILDER_COMPRESSION_LEVEL: '1' } }
)
