import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn, fork, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import {command,prepareShutdown} from '../upstream/libraries/desktop-runtime/lifecycle.mjs'
import {killProcessTree,firstFreePort} from '../upstream/libraries/desktop-runtime/process.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const config = JSON.parse(fs.readFileSync(path.join(root,'config/runtime.json'))), runtime = {...config,...config[process.platform]}
const upstream = path.join(root,'upstream')
const dev = process.argv.includes('--dev'), win = process.platform==='win32'
// Linux keeps the workspace in XDG's data folder (~/.local/share), like desktop.cjs.
const profile = path.resolve(process.env.OVERLEAF_DESKTOP_PROFILE || (dev ? path.join(root,'.dev-profile') : win ? path.join(process.env.LOCALAPPDATA,'LocalOverleafDesktop') : path.join(process.env.XDG_DATA_HOME || path.join(process.env.HOME,'.local/share'),'LocalOverleafDesktop')))
// A development profile can run beside the installed app on another loopback IP.
const host = dev ? (process.env.OVERLEAF_INTERNAL_HOST || runtime.host) : runtime.host
// The window's address: port 8784, or the next free one when another program holds it (a second
// copy of this app stops at the fixed internal ports below instead). The same programs give the
// same port, so what the browser keeps per address (UI choices) stays. An explicit port is kept.
const port = Number(process.env.OVERLEAF_DESKTOP_PORT) || await firstFreePort('127.0.0.1',runtime.port)
const url = `http://localhost:${port}`
const binary = key => path.join(root,'runtime',runtime[key])
const dirs = ['mongo','redis','logs','nginx/logs','nginx/temp','data/compiles','data/output','data/cache','data/user_files','data/template_files','data/history/overleaf-project-blobs','data/history/overleaf-global-blobs','data/history/overleaf-chunks','data/history/overleaf-zips','tmp/uploads','tmp/dumpFolder','tmp/projectHistories']
for(const dir of dirs) fs.mkdirSync(path.join(profile,dir),{recursive:true})
const logdir = path.join(profile,'logs'), children = new Map()
let stopping = false, ready = false, cancelStartup = false, startupFinished = false
const started=performance.now()
let phaseStarted=started
const timing=label=>{const now=performance.now();console.log(`[timing] ${label}: ${Math.round(now-phaseStarted)} ms; total ${Math.round(now-started)} ms`);phaseStarted=now}
let control
const secretsPath = path.join(profile,'secrets.json')
if(!fs.existsSync(secretsPath)) fs.writeFileSync(secretsPath,JSON.stringify(Object.fromEntries(['api','history','session','jwt','invite'].map(key=>[key,crypto.randomBytes(32).toString('hex')]))),{flag:'wx',mode:0o600})
const secrets = JSON.parse(fs.readFileSync(secretsPath))
// MiKTeX needs a writable tree, so an installed app copies it to the profile. TeX Live
// runs from the read-only install and writes its caches to TEXMFVAR (below).
const tex = dev || !win ? path.join(root,'runtime/tex') : path.join(profile,'tex')
const texbin = path.join(tex,win ? 'texmfs/install/miktex/bin/x64' : 'bin/x86_64-linux')
const texPreparing=path.join(profile,'tex-preparing')
const texNeedsPrepare=win&&(fs.existsSync(texPreparing)||!fs.existsSync(texbin))
const forward = p => p.replaceAll('\\','/')
// Git sync runs the system git, found here since PATH below is replaced (Windows: Git for Windows'
// cmd\git.exe, which brings its own ssh). None: the Git dialogs say how to install it.
const git = (win?[process.env.ProgramFiles,process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Programs')].filter(Boolean).map(d=>path.join(d,'Git/cmd/git.exe')).concat((process.env.PATH||'').split(';').map(d=>path.join(d,'git.exe'))):['/usr/bin/git','/usr/local/bin/git']).find(p=>fs.existsSync(p))||''
const env = {...process.env, NODE_ENV:'production', OVERLEAF_CONFIG:path.join(root,'config/overleaf.cjs'),
  OVERLEAF_DESKTOP_GIT:git,
  // New projects' folders: Documents/Local Overleaf (desktop.cjs gives the system's Documents);
  // a development profile keeps its own.
  OVERLEAF_DESKTOP_PROJECTS:process.env.OVERLEAF_DESKTOP_PROJECTS||(dev?path.join(profile,'projects'):path.join(process.env.USERPROFILE||process.env.HOME,'Documents','Local Overleaf')),
  OVERLEAF_DESKTOP_WATCH:process.argv.includes('--watch')?'1':'0',
  OVERLEAF_SOURCE:upstream, OVERLEAF_DESKTOP_PROFILE:profile, OVERLEAF_INTERNAL_HOST:host,
  WEB_API_PORT:String(runtime.webPort),
  OVERLEAF_MONGO_URL:`mongodb://${host}:27017/sharelatex?replicaSet=overleaf`,
  OVERLEAF_REDIS_HOST:host, REDIS_HOST:host, OVERLEAF_REDIS_PORT:'6379', REDIS_PORT:'6379',
  OVERLEAF_SITE_URL:url, OVERLEAF_APP_NAME:'Local Overleaf Desktop', LISTEN_ADDRESS:host,
  ALLOWED_ORIGINS:`${url},http://127.0.0.1:${port}`, BLOCK_CROSS_ORIGIN_REQUESTS:'true',
  WEB_API_USER:'overleaf', WEB_API_PASSWORD:secrets.api, STAGING_PASSWORD:secrets.history,
  V1_HISTORY_PASSWORD:secrets.history, CRYPTO_RANDOM:secrets.session, OT_JWT_AUTH_KEY:secrets.jwt,
  OVERLEAF_INVITE_TOKEN_SECRET:secrets.invite, EMAIL_CONFIRMATION_DISABLED:'true',
  V1_HISTORY_URL:`http://${host}:3100/api`, OVERLEAF_HISTORY_BACKEND:'fs', OVERLEAF_FILESTORE_BACKEND:'fs',
  EXTERNAL_AUTH:'none', GIT_BRIDGE_ENABLED:'false', ENABLE_CONVERSIONS:'true',
  SITE_MAINTENANCE_FILE:path.join(profile,'site_status'),
  // The shipped TeX tree, not the profile copy: that copy is made once and never gains new packages.
  LATEXINDENT_SCRIPT:path.join(root,'runtime/tex',win?'texmfs/install':'texmf-dist','scripts/latexindent/latexindent.pl'),
  ENABLED_LINKED_FILE_TYPES:'project_file,project_output_file',
  NODE_OPTIONS:'', LANG:'C', LC_ALL:'C', LC_CTYPE:'C',
  // Node keeps the services' compiled code between launches: 0.6 s less startup (4.6 to 4.0 s here)
  NODE_COMPILE_CACHE:path.join(profile,'cache','node'),
  // Linux: Perl, Ghostscript (epstopdf) and pdftocairo come from the system (the .deb depends on them).
  PATH:(win?[texbin,path.dirname(binary('perl')),path.join(root,'runtime/perl/c/bin'),path.dirname(binary('node')),process.env.SystemRoot+'/System32']:[texbin,path.dirname(binary('node')),'/usr/local/bin','/usr/bin','/bin']).join(path.delimiter),
  NODE_CONFIG:JSON.stringify({maxFileUploadSize:String(Number.MAX_SAFE_INTEGER),persistor:{backend:'fs',useSubdirectories:true},mongo:{uri:`mongodb://${host}:27017/sharelatex?replicaSet=overleaf`},blobStore:{globalBucket:forward(path.join(profile,'data/history/overleaf-global-blobs')),projectBucket:forward(path.join(profile,'data/history/overleaf-project-blobs'))},chunkStore:{bucket:forward(path.join(profile,'data/history/overleaf-chunks'))},zipStore:{bucket:forward(path.join(profile,'data/history/overleaf-zips'))}})
}
delete env.FONTCONFIG_FILE
delete env.FONTCONFIG_PATH
// TeX Live writes its caches (luaotfload, fontconfig) to the profile; XeTeX finds fonts through fonts.conf.
// It never downloads a missing package: the user's ~/texmf can hold one.
if(!win)Object.assign(env,{TEXMFVAR:path.join(profile,'texmf-var'),TEXMFCONFIG:path.join(profile,'texmf-config'),TEXMFHOME:path.join(process.env.HOME,'texmf'),FONTCONFIG_FILE:path.join(profile,'fonts.conf')})
for(const name of ['CHAT','CLSI','DOCSTORE','DOCUMENT_UPDATER','DOCUPDATER','FILESTORE','HISTORY_V1','PROJECT_HISTORY','REALTIME','WEB','WEB_API']) env[`${name}_HOST`]=host
const nodeFlags = ['--require',path.join(upstream,'.pnp.cjs'),'--import',pathToFileURL(path.join(upstream,'.pnp.register.mjs')).href]
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms))
async function waitPort(address,port,timeout=60000) {
  const deadline=Date.now()+timeout
  while(Date.now()<deadline) {
    if(cancelStartup&&!startupFinished)throw new Error('Startup cancelled')
    if(await new Promise(resolve=>{const s=net.connect({host:address,port});s.setTimeout(500);s.once('connect',()=>{s.destroy();resolve(true)});s.once('error',()=>resolve(false));s.once('timeout',()=>{s.destroy();resolve(false)})})) return
    await sleep(25)
  }
  throw new Error(`Service did not listen at ${address}:${port}. See ${logdir}`)
}
async function requireFree(address,port) {
  await firstFreePort(address,port,1).catch(()=>{throw new Error(`Port ${address}:${port} is in use: by another program, or this app is already running.`)})
}
function launch(name,exe,args,extra={}) {
  if(cancelStartup&&!startupFinished)throw new Error('Startup cancelled')
  const out=fs.openSync(path.join(logdir,`${name}.log`),'a')
  // Linux: each child leads its own process group, so killProcessTree reaches its helpers too.
  const child=spawn(exe,args,{cwd:upstream,env,windowsHide:true,detached:!win,stdio:['ignore',out,out],...extra})
  fs.closeSync(out); children.set(name,child)
  child.on('error',error=>{console.error(name,error);if(!stopping) shutdown(1)})
  child.on('exit',(code)=>{if(ready&&!stopping){console.error(`${name} exited (${code})`);if(name!=='webpack')shutdown(1)}})
  return child
}
function nodeService(name,entry,extra={}) {
  const out=fs.openSync(path.join(logdir,`${name}.log`),'a')
  const inspector=process.env.OVERLEAF_INSPECT===name?['--inspect=127.0.0.1:9230']:[]
  // A 4 MB young generation (V8 grows it to 16 MB): the nine services' memory (PSS) after start
  // 1.37 -> 0.92 GB, after compiles 1.57 -> 1.01 GB, with start and compile times unchanged.
  const child=launch(name,binary('node'),[...inspector,'--max-semi-space-size=4',...nodeFlags,'--import',pathToFileURL(path.join(root,'scripts/service.mjs')).href,path.join(upstream,entry)],{env:{...env,OVERLEAF_DESKTOP_SERVICE:name,...extra},stdio:['ignore',out,out,'ipc']})
  fs.closeSync(out)
  return child
}
async function runNode(name,entry,args=[],cwd=upstream) {
  const child=launch(name,binary('node'),[...nodeFlags,entry,...args],{cwd})
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
  children.delete(name)
  if(code!==0) throw new Error(`${name} failed (${code}); see ${path.join(logdir,name+'.log')}`)
}
async function waitExit(child,ms=15000){
  if(child.exitCode!==null||child.signalCode!==null)return
  await new Promise((resolve,reject)=>{
    const done=()=>{clearTimeout(timer);resolve()}
    const timer=setTimeout(()=>{child.off('exit',done);reject(new Error(`Process ${child.pid} did not exit`))},ms)
    child.once('exit',done)
  })
}
// Never throws, so a failed kill cannot stop the shutdown sequence from finishing.
const forceStop=child=>{try{killProcessTree(child.pid)}catch(error){console.error(error.message)}}
// reply(status, message) answers a stop request once saving has succeeded or was refused.
async function shutdown(code=0,reply=()=>{}) {
  if(!startupFinished){cancelStartup=true;const copy=children.get('tex-setup');if(copy?.exitCode===null)copy.kill();return}
  if(stopping){reply(202,'Already stopping.');return}
  stopping=true
  const stopStarted=performance.now()
  console.log('Saving documents and stopping Overleaf...')
  progress(1,'Saving your work','Finishing document and history updates before closing.','shutdown')
  try{
    if(ready){
      await prepareShutdown((name,action)=>command(children.get(name),action))
      fs.writeFileSync(env.SITE_MAINTENANCE_FILE,'closed')
    }
  }catch(error){
    stopping=false
    console.error('Shutdown cancelled: '+error.message)
    if(process.connected)process.send({type:'shutdown-error',message:error.message})
    reply(409,'Shutdown cancelled: '+error.message)
    return false
  }
  console.log(`[timing] saved: ${Math.round(performance.now()-stopStarted)} ms`)
  reply(200,'Saved; stopping services.')
  control?.close()
  progress(2,'Stopping the editor','Your changes are saved. Closing the editor services.','shutdown')
  const services=[...children].filter(([,child])=>child.connected)
  for(const [,child] of services)child.send({type:'desktop-command',command:'commit',id:0})
  try{await Promise.all(services.map(([,child])=>waitExit(child)))}catch(error){console.error(error.message);code=1}
  progress(3,'Closing local storage','Finishing database shutdown. This window will close automatically.','shutdown')
  // The frontend watcher is stateless and never exits by itself; waiting on it only adds a forced kill.
  const webpack=children.get('webpack')
  if(webpack?.exitCode===null) forceStop(webpack)
  // Editor services have drained; the stateless proxy need not wait on idle browsers.
  if(children.has('nginx')) spawnSync(binary('nginx'),['-p','./','-c','nginx.conf','-s','stop'],{cwd:path.join(profile,'nginx'),windowsHide:true})
  if(children.has('redis')) spawnSync(binary('redisCli'),['-h',host,'SHUTDOWN'],{windowsHide:true})
  if(children.has('mongo')) {try{await runNode('mongo-stop',path.join(root,'scripts/database.mjs'),['stop'])}catch{code=1}}
  for(const [name,child] of children) {
    try{await waitExit(child,5000)}catch(error){console.error(name,error.message);code=1}
    // Force-stop only non-database helpers after saving has succeeded.
    if(child.exitCode===null&&child.signalCode===null&&!['mongo','redis'].includes(name))forceStop(child)
  }
  console.log(`[timing] shutdown complete: ${Math.round(performance.now()-stopStarted)} ms`)
  console.log('Stopped.'); process.exit(code)
}
process.on('SIGINT',()=>shutdown());process.on('SIGTERM',()=>shutdown());process.on('message',m=>{if(m==='shutdown')shutdown()})
process.on('disconnect',()=>shutdown()) // Electron crash/forced close: still flush and stop services.

function progress(step,title,detail,mode='startup'){console.log(title);if(process.connected)process.send({type:'progress',mode,step,title,detail})}
try {
  progress(1,'Preparing LaTeX',texNeedsPrepare?'Setting up your bundled LaTeX tools. First launch can take a little longer.':'Checking your LaTeX tools and font cache.')
  for(const p of [27017,6379,runtime.webPort,3010,3013,3016,3003,3009,3100,3054,3026,8080])await requireFree(host,p)
  await requireFree('127.0.0.1',port)
  if(texNeedsPrepare){
    console.log('Preparing the private LaTeX installation...')
    fs.writeFileSync(texPreparing,'Incomplete seed copy; retry before using this TeX installation.')
    const copy=launch('tex-setup',path.join(process.env.SystemRoot,'System32/robocopy.exe'),[path.join(root,'runtime/tex'),tex,'/E','/MT:8','/R:0','/W:0','/NFL','/NDL','/NP'])
    const result=await new Promise((resolve,reject)=>{copy.once('error',reject);copy.once('exit',resolve)})
    children.delete('tex-setup')
    if(cancelStartup)throw new Error('Startup cancelled')
    if(result===null||result>=8)throw new Error('Could not prepare LaTeX; see tex-setup.log')
  }
  if(win&&!fs.existsSync(path.join(tex,'texmfs/config/fontconfig/config/fonts.conf'))){
    console.log('Preparing local font maps and caches...')
    for(const [exe,args] of [['miktex.exe',['fontmaps','configure']],['fc-cache.exe',['-f']]]){
      const cache=spawnSync(path.join(texbin,exe),args,{env,windowsHide:true,encoding:'utf8',timeout:180000})
      if(cache.error||cache.status!==0)throw cache.error||new Error(cache.stderr)
    }
  }
  // XeTeX looks fonts up by name in fontconfig: the system's fonts plus TeX Live's.
  if(!win){
    const dirs=['opentype','truetype'].map(dir=>`<dir>${path.join(tex,'texmf-dist/fonts',dir).replaceAll('&','&amp;').replaceAll('<','&lt;')}</dir>`)
    fs.writeFileSync(env.FONTCONFIG_FILE,`<?xml version="1.0"?>\n<fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include>${dirs.join('')}</fontconfig>\n`)
  }
  if(fs.existsSync(texPreparing))fs.unlinkSync(texPreparing)
  fs.writeFileSync(env.SITE_MAINTENANCE_FILE,'')
  timing('environment')
  progress(2,'Opening local storage','Connecting to your saved projects and document history.')
  // east checks every migration against Mongo (0.4 s): skipped while the list of migrations is
  // the one last applied to this profile's database
  const migrations=path.join(upstream,'tools/migrations'),applied=path.join(profile,'migrations-applied.txt')
  const list=fs.readdirSync(migrations).filter(name=>/^\d+_.+\.mjs$/.test(name)).join('\n')
  const migrate=!fs.existsSync(applied)||fs.readFileSync(applied,'utf8')!==list
  // Linux: MongoDB's Ubuntu 20.04 build links OpenSSL 1.1, which 22.04 and newer no longer
  // carry: the copy from 20.04 ships beside it, in its lib folder.
  const mongoLib=path.join(path.dirname(binary('mongo')),'../lib')
  // Spare the disk on a personal machine: turn off 1 s diagnostic dumps (FTDC), refresh internal
  // sessions hourly instead of every 5 min, checkpoint every 10 min instead of every minute, and
  // batch journal commits at 500 ms. Clean shutdown still runs a full checkpoint.
  launch('mongo',binary('mongo'),[
    '--bind_ip',host,'--port','27017','--dbpath',path.join(profile,'mongo'),'--replSet','overleaf',
    '--syncdelay','600','--journalCommitInterval','500',
    '--setParameter','diagnosticDataCollectionEnabled=false',
    '--setParameter','logicalSessionRefreshMillis=3600000'
  ],win?{}:{env:{...env,LD_LIBRARY_PATH:[mongoLib,process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}})
  // Redis logs to the AOF without periodic RDB forks or per-second fsyncs: the OS flushes in the
  // background, SHUTDOWN fsyncs on quit, and project edits already reach the folder within ~1 s.
  // Per-second fsyncs plus 5-minute RDB snapshots amplified SSD stalls into multi-minute freezes.
  launch('redis',binary('redis'),[
    '--bind',host,'--port','6379','--dir',forward(path.join(profile,'redis')),
    '--save','','--appendonly','yes','--appendfsync','no','--no-appendfsync-on-rewrite','yes'
  ])
  // The services start with the databases, as their clients wait for Mongo and Redis; web too,
  // unless the database must be migrated first.
  const web=()=>nodeService('web','services/web/app.mjs',{ENABLED_SERVICES:'web,api',WEB_PORT:String(runtime.webPort)})
  if(!migrate)web()
  const services=[['chat','app.js'],['clsi','app.js'],['docstore','app.js'],['document-updater','app.js'],['filestore','app.js'],['history-v1','app.js'],['project-history','app.js'],['real-time','app.js']]
  for(const [name,entry] of services)nodeService(name,`services/${name}/${entry}`,name==='history-v1'?{NODE_CONFIG_DIR:path.join(upstream,'services/history-v1/config')}:{})
  await Promise.all([waitPort(host,27017),waitPort(host,6379)])
  await runNode('mongo-init',path.join(root,'scripts/database.mjs'),['init'])
  timing('databases')
  progress(3,'Preparing your projects','Making sure your workspace is ready for this version.')
  createRequire(import.meta.url)(path.join(upstream,'.pnp.cjs')).setup()
  if(migrate){
    const east=createRequire(path.join(migrations,'package.json')).resolve('east/bin/east')
    // east resolves an adapter containing path.sep against cwd, then import()s it: Windows needs
    // a file URL (no backslash, and import() refuses C:\), Linux an absolute path.
    const adapter=path.join(migrations,'lib/adapter.mjs')
    await runNode('migrations',path.join(root,'scripts/service.mjs'),[east,'--es-modules','--adapter',win?pathToFileURL(adapter).href:adapter,'migrate','-t','server-ce'],migrations)
    fs.writeFileSync(applied,list)
    web()
  }
  timing('migrations')
  progress(4,'Starting the editor','Getting editing, PDF compilation and history ready.')
  await Promise.all([runtime.webPort,3010,3013,3016,3003,3009,3100,3054,3026].map(p=>waitPort(host,p)))
  timing('services')
  progress(5,'Opening your workspace','Almost there. Checking the connection to your editor.')
  const nginx=fs.readFileSync(path.join(root,'config/nginx.conf'),'utf8').replaceAll('@HOST@',host).replaceAll('@PORT@',String(port)).replaceAll('@WEB_PORT@',String(runtime.webPort)).replaceAll('@PUBLIC@',forward(path.join(upstream,'services/web/public'))).replaceAll('@OUTPUT@',forward(path.join(profile,'data/output'))).replaceAll('@RUNTIME@',win?'native-windows':'native-linux').replaceAll('@MIME@',forward(path.join(path.dirname(binary('nginx')),'conf/mime.types')))
  fs.writeFileSync(path.join(profile,'nginx/nginx.conf'),nginx)
  // Nginx's Windows argv is ANSI; relative ASCII arguments preserve Unicode cwd.
  launch('nginx',binary('nginx'),['-p','./','-c','nginx.conf'],{cwd:path.join(profile,'nginx')})
  await waitPort('127.0.0.1',port)
  const response=await fetch(url+'/project');if(!response.ok)throw new Error(`Workspace returned HTTP ${response.status}`)
  await response.body.cancel()
  if(cancelStartup)throw new Error('Startup cancelled')
  ready=true;startupFinished=true;timing('workspace');console.log(`READY ${url} ; logs: ${logdir}`)
  const controlToken=crypto.randomBytes(32).toString('hex')
  control=http.createServer((req,res)=>{if(req.method!=='POST'||req.url!=='/stop'||req.headers.authorization!==`Bearer ${controlToken}`){res.writeHead(403).end();return}shutdown(0,(status,message)=>res.writeHead(status).end(message))})
  await new Promise(resolve=>control.listen(0,'127.0.0.1',resolve))
  fs.writeFileSync(path.join(profile,'control.json'),JSON.stringify({port:control.address().port,token:controlToken,pid:process.pid}))
  process.send?.({type:'ready',url,logs:logdir})
  if(process.argv.includes('--watch')){
    const webRequire=createRequire(path.join(upstream,'services/web/package.json'))
    launch('webpack',binary('node'),[...nodeFlags,webRequire.resolve('webpack-cli/bin/cli.js'),'--config','webpack.config.desktop.cjs','--watch'],{cwd:path.join(upstream,'services/web')})
    console.log('Watching frontend sources. Reload Chrome after a successful rebuild; source maps are enabled.')
  }
  if(process.argv.includes('--browser')) {
    const candidates=[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).map(p=>path.join(p,'Google/Chrome/Application/chrome.exe'))
    const chrome=candidates.find(p=>fs.existsSync(p))
    if(chrome)spawn(chrome,[url],{windowsHide:true,detached:true,stdio:'ignore'}).unref()
  }
} catch(error) {startupFinished=true;if(!cancelStartup)console.error(error.stack);await shutdown(cancelStartup?0:1)}
