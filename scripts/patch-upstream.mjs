import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
function replace(file, before, after){const p=path.join(root,file);let s=fs.readFileSync(p,'utf8');if(s.includes(after))return;if(!s.includes(before))throw Error(`Patch target changed: ${file}`);fs.writeFileSync(p,s.replaceAll(before,after))}
replace('config/overleaf.cjs',"const DATA_DIR = '/var/lib/overleaf/data'","const DATA_DIR = Path.join(process.env.OVERLEAF_DESKTOP_PROFILE, 'data')")
replace('config/overleaf.cjs',"const TMP_DIR = '/var/lib/overleaf/tmp'","const TMP_DIR = Path.join(process.env.OVERLEAF_DESKTOP_PROFILE, 'tmp')")
replace('config/overleaf.cjs',"'http://127.0.0.2:3000'","`http://${process.env.OVERLEAF_INTERNAL_HOST}:${process.env.WEB_API_PORT || 4000}`")
replace('config/overleaf.cjs',"'http://127.0.0.2:3054'","`http://${process.env.OVERLEAF_INTERNAL_HOST}:3054`")
replace('config/overleaf.cjs',"'http://127.0.0.2:3100/api'","`http://${process.env.OVERLEAF_INTERNAL_HOST}:3100/api`")
replace('config/overleaf.cjs',"'http://127.0.0.2:8080'","`http://${process.env.OVERLEAF_INTERNAL_HOST}:8080`")
for(const name of ['project','global'])replace('config/overleaf.cjs',`'/var/lib/overleaf/data/history/overleaf-${name}-blobs'`,`Path.join(DATA_DIR, 'history/overleaf-${name}-blobs')`)
replace('upstream/services/history-v1/app.js',"app.listen(port, '127.0.0.2', err => {","app.listen(port, process.env.LISTEN_ADDRESS || '127.0.0.1', err => {")
replace('upstream/.pnp.register.mjs',"if (specifier.startsWith('file://')) {", "if (path.isAbsolute(specifier)) {\n      url = pathToFileURL(specifier).href\n    } else if (specifier.startsWith('file://')) {")
replace('upstream/services/notifications/app.ts', 'if (import.meta.url === `file://${process.argv[1]}`) {', 'if (import.meta.main) {')
// These are virtual project-tree paths, shared by history, compile and export.
replace('upstream/services/web/app/src/Features/Project/ProjectEntityHandler.mjs', "import path from 'node:path'", "import path from 'node:path/posix'")
const archiveFile='upstream/services/web/app/src/Features/Uploads/ArchiveManager.mjs'
replace(archiveFile, "import Path from 'node:path'", "import Path from 'node:path'\nimport {resolveResourcePath} from '../../../../../../libraries/desktop-runtime/paths.mjs'")
replace(archiveFile, '  const dest = `${destination}/${transformedFilename}`\n  if (dest !== Path.normalize(dest)) {', '  const dest = resolveResourcePath(destination, transformedFilename)\n  if (transformedFilename !== Path.posix.normalize(transformedFilename)) {')
const importFile='upstream/services/web/app/src/Features/Uploads/FileSystemImportManager.mjs'
replace(importFile, "Path.join('/', name)", "Path.posix.join('/', name)")
replace(importFile, "Path.join('/', Path.relative(dirPath, filePath))", "Path.posix.join('/', Path.relative(dirPath, filePath).split(Path.sep).join('/'))")
replace('upstream/services/web/app/src/Features/Compile/CompileController.mjs', "Path.resolve('/', testPath)", "Path.posix.resolve('/', testPath)")
replace('upstream/services/clsi/app/js/SynctexOutputParser.js', 'record.file = Path.relative(baseDir, value)', "record.file = Path.relative(baseDir, value).split(Path.sep).join('/')")
replace('upstream/services/clsi/app/js/ResourceWriter.js', "    const path = Path.normalize(Path.join(basePath, resourcePath))\n    if (path.slice(0, basePath.length + 1) !== basePath + '/') {\n      return callback(new Error('resource path is outside root directory'))\n    } else {\n      return callback(null, path)\n    }", "    try { return callback(null, resolveResourcePath(basePath, resourcePath)) }\n    catch (error) { return callback(error) }")
const resourceWriter=path.join(root,'upstream/services/clsi/app/js/ResourceWriter.js')
if(!fs.readFileSync(resourceWriter,'utf8').includes('desktop-runtime/paths.mjs'))fs.writeFileSync(resourceWriter,"import {resolveResourcePath} from '../../../../libraries/desktop-runtime/paths.mjs'\n"+fs.readFileSync(resourceWriter,'utf8'))
// Unused legacy native addon: the live file detectors use the existing file-type package.
const webfile=path.join(root,'upstream/services/web/package.json');const pkg=JSON.parse(fs.readFileSync(webfile));delete pkg.dependencies.mmmagic;fs.writeFileSync(webfile,JSON.stringify(pkg,null,2)+'\n')
const helper=path.join(root,'upstream/libraries/desktop-runtime');fs.mkdirSync(helper,{recursive:true})
fs.writeFileSync(path.join(helper,'process.mjs'),`import {spawnSync} from 'node:child_process'\nexport function killProcessTree(pid, signal='SIGTERM') {\n  if(!Number.isInteger(pid)||pid<=0)throw new Error('Invalid child PID')\n  if(process.platform==='win32'){const r=spawnSync('taskkill.exe',['/PID',String(pid),'/T','/F'],{windowsHide:true});if(r.error)throw r.error}\n  else process.kill(-pid,signal)\n}\n`)
for(const file of ['upstream/services/clsi/app/js/LocalCommandRunner.js','upstream/services/filestore/app/js/SafeExec.js']){
 const p=path.join(root,file);let s=fs.readFileSync(p,'utf8')
 if(!s.includes('desktop-runtime/process.mjs'))s="import {killProcessTree} from '../../../../libraries/desktop-runtime/process.mjs'\n"+s
 s=s.replace('process.kill(-pid)', 'killProcessTree(pid)').replace("process.kill(-child.pid, options.killSignal || 'SIGTERM')","killProcessTree(child.pid, options.killSignal || 'SIGTERM')")
 s=s.replace('detached: true','detached: process.platform !== \'win32\', windowsHide: true')
 if(file.includes('LocalCommandRunner')&&!s.includes('const compileTimer'))s=s.replace("    let stdout = ''", "    const compileTimer = timeout > 0 ? setTimeout(() => CommandRunner.kill(proc.pid, () => {}), timeout) : null\n    proc.once('close', () => clearTimeout(compileTimer))\n    proc.once('error', () => clearTimeout(compileTimer))\n    let stdout = ''")
 if(file.includes('LocalCommandRunner')){
  s=s.replace("stdio: ['pipe', 'pipe', 'ignore']", "stdio: ['pipe', 'pipe', 'pipe']")
  if(!s.includes("let stderr = ''"))s=s.replace("    let stdout = ''", "    let stdout = ''\n    let stderr = ''\n    proc.stderr.setEncoding('utf8').on('data', data => (stderr += data))")
  s=s.replace('{ stdout, exitCode: code }','{ stdout, stderr, exitCode: code }')
  s=s.replace('timeouts and sandboxing are not enabled with CommandRunner','compilation runs with the local user permissions')
 }
 fs.writeFileSync(p,s)
}
const locals=path.join(root,'upstream/services/web/app/src/infrastructure/ExpressLocals.mjs')
let localsText=fs.readFileSync(locals,'utf8')
if(!localsText.includes('OVERLEAF_DESKTOP_WATCH')){
 localsText="import fs from 'node:fs'\n"+localsText
 localsText=localsText.replace('function getWebpackAssets(entrypoint, section) {', "function getWebpackAssets(entrypoint, section) {\n  if (process.env.OVERLEAF_DESKTOP_WATCH === '1') {\n    try { webpackManifest = JSON.parse(fs.readFileSync(new URL('../../../public/manifest.json', import.meta.url), 'utf8')) }\n    catch { /* Keep the previous manifest while webpack writes its replacement. */ }\n  }")
 fs.writeFileSync(locals,localsText)
}
// The layout links CSS before scripts, so the stylesheet path must reload the manifest too.
replace('upstream/services/web/app/src/infrastructure/ExpressLocals.mjs', "function getWebpackAssets(entrypoint, section) {\n  if (process.env.OVERLEAF_DESKTOP_WATCH === '1') {", "function reloadWatchedWebpackManifest() {\n  if (process.env.OVERLEAF_DESKTOP_WATCH === '1') {")
replace('upstream/services/web/app/src/infrastructure/ExpressLocals.mjs', "    catch { /* Keep the previous manifest while webpack writes its replacement. */ }\n  }\n  if (IN_CI) {", "    catch { /* Keep the previous manifest while webpack writes its replacement. */ }\n  }\n}\nfunction getWebpackAssets(entrypoint, section) {\n  reloadWatchedWebpackManifest()\n  if (IN_CI) {")
replace('upstream/services/web/app/src/infrastructure/ExpressLocals.mjs', "    res.locals.buildStylesheetPath = function (cssFileName) {\n      return", "    res.locals.buildStylesheetPath = function (cssFileName) {\n      reloadWatchedWebpackManifest()\n      return")
fs.copyFileSync(path.join(root,'config/webpack.desktop.cjs'),path.join(root,'upstream/services/web/webpack.config.desktop.cjs'))
replace('upstream/services/web/webpack.config.js', "path.join(__dirname, 'modules/*/frontend/js/pages/**/*.{js,jsx,ts,tsx}')", "path.join(__dirname, 'modules/*/frontend/js/pages/**/*.{js,jsx,ts,tsx}').split(path.sep).join('/')")
replace('upstream/services/web/webpack.config.js', "path.join(__dirname, 'frontend/js/pages/**/*.{js,jsx,ts,tsx}')", "path.join(__dirname, 'frontend/js/pages/**/*.{js,jsx,ts,tsx}').split(path.sep).join('/')")
replace('upstream/services/web/webpack.config.js', '.relative(__dirname, page)', ".relative(__dirname, page).split(path.sep).join('/')")
replace('upstream/services/web/webpack.config.js', ".relative(path.join(__dirname, 'frontend/js/'), page)", ".relative(path.join(__dirname, 'frontend/js/'), page).split(path.sep).join('/')")
console.log('Windows compatibility patches applied.')
replace('upstream/services/document-updater/scripts/flush_all.js', '  await ProjectFlusher.promises.flushAllProjects(options)', "  const {failure} = await ProjectFlusher.promises.flushAllProjects(options)\n  if (failure.length) throw new Error(`Failed to flush ${failure.length} projects`)")
replace('upstream/services/project-history/scripts/flush_all.js', '      process.exit(0)', '      process.exit(failedProjects ? 1 : 0)')
