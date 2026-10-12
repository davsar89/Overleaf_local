// Packs this development checkout for another computer, Windows or Linux:
//   node scripts/export-dev.mjs [destination]   (default dist/portable)
// - overleaf-desktop.bundle: the whole git history, to clone.
// - uncommitted.patch and untracked.tar: work not committed yet.
// - dependencies.tar: Yarn and its offline cache, which also holds the Linux and
//   macOS native packages (supportedArchitectures in upstream/.yarnrc.yml).
// - windows.tar: the prepared Windows tools, so another Windows PC needs neither
//   prepare-runtime.ps1 nor C++ build tools: runtime/ (Node, MongoDB, Redis, Nginx,
//   Perl, MiKTeX), Electron and the natively built Yarn packages.
// Workspaces (.dev-profile), build outputs, logs, caches and MiKTeX's repository
// token stay behind.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const out=path.resolve(process.argv[2]||path.join(root,'dist/portable'))
if(fs.existsSync(out)&&fs.readdirSync(out).length)throw new Error(`${out} is not empty`)
fs.mkdirSync(out,{recursive:true})
function run(command,args,ok=[0]){
 const r=spawnSync(command,args,{cwd:root,maxBuffer:2**31-1,windowsHide:true})
 if(r.error)throw r.error
 if(!ok.includes(r.status))throw new Error(`${command} ${args.join(' ')}: ${r.stderr}`)
 return r.stdout
}
// Windows' own tar (bsdtar) takes drive-letter paths; Git's GNU tar reads "C:" as a host.
const tar=process.platform==='win32'?path.join(process.env.SystemRoot,'System32/tar.exe'):'tar'

const bundle=path.join(out,'overleaf-desktop.bundle')
run('git',['bundle','create',bundle,'--all'])
const patch=run('git',['diff','--binary','--no-color','HEAD'])
if(patch.length)fs.writeFileSync(path.join(out,'uncommitted.patch'),patch)
// Untracked files go in a tar, byte for byte: in a patch, text=auto eol=lf would
// rewrite the line endings of a binary file that looks like text, such as a PDF.
const untracked=run('git',['ls-files','--others','--exclude-standard','-z']).toString().split('\0').filter(file=>file&&!path.resolve(root,file).startsWith(out+path.sep))

// Paths under `starts`, minus what `skip` matches, archived without recursion.
function pack(file,starts,skip=()=>false){
 const names=[]
 const walk=rel=>{
  if(skip(rel))return
  names.push(rel)
  const p=path.join(root,rel)
  if(fs.lstatSync(p).isDirectory())for(const name of fs.readdirSync(p))walk(`${rel}/${name}`)
 }
 starts.filter(rel=>fs.existsSync(path.join(root,rel))).forEach(walk)
 const list=path.join(out,`${file}.list`)
 fs.writeFileSync(list,names.join('\n')+'\n')
 run(tar,['-cf',path.join(out,file),'--no-recursion','-T',list])
 fs.rmSync(list)
}
if(untracked.length)pack('untracked.tar',untracked)
pack('dependencies.tar',['upstream/.yarn/cache','runtime/yarn'])
// MiKTeX obtains an anonymous, short-lived repository API token; scrubbed copies go in instead.
const token=/^AuthToken(?:NotValidAfter)?=.*\r?\n/gm
const scrubbed=[]
pack('windows.tar',['runtime','node_modules','upstream/.yarn/unplugged','upstream/.yarn/install-state.gz','upstream/.pnp.cjs','upstream/.pnp.loader.mjs'],rel=>{
 if(rel==='runtime/yarn'||/^runtime\/tex\/texmfs\/data\/(miktex\/(log|tmp)|luatex-cache)$/.test(rel)||/^runtime\/tex\/texmfs\/(config|data)\/fontconfig$/.test(rel))return true
 if(!/^runtime\/tex\/texmfs\/config\/.*\.ini$/.test(rel)||!/^AuthToken/m.test(fs.readFileSync(path.join(root,rel),'utf8')))return false
 scrubbed.push(rel);return true
})
const temp=fs.mkdtempSync(path.join(out,'scrubbed-'))
for(const rel of scrubbed){
 fs.mkdirSync(path.dirname(path.join(temp,rel)),{recursive:true})
 fs.writeFileSync(path.join(temp,rel),fs.readFileSync(path.join(root,rel),'utf8').replace(token,''))
}
if(scrubbed.length)run(tar,['-rf',path.join(out,'windows.tar'),'-C',temp,...scrubbed])
fs.rmSync(temp,{recursive:true})

const head=run('git',['log','-1','--format=%h %s']).toString().trim()
fs.writeFileSync(path.join(out,'README.txt'),`Local Overleaf Desktop development checkout, packed ${new Date().toISOString().slice(0,10)} at ${head}.

Restore, on Windows or Linux:
  git clone overleaf-desktop.bundle overleaf-desktop
  cd overleaf-desktop
${patch.length?'  git apply --binary ../uncommitted.patch\n':''}${untracked.length?'  tar -xf ../untracked.tar\n':''}  tar -xf ../dependencies.tar
On Windows, also unpack the prepared tools (instead of scripts/prepare-runtime.ps1)
and rebuild MiKTeX's font configuration for the new folder:
  tar -xf ../windows.tar
  runtime\\tex\\texmfs\\install\\miktex\\bin\\x64\\miktex fontmaps configure
  runtime\\tex\\texmfs\\install\\miktex\\bin\\x64\\fc-cache -f
On Linux, install the JavaScript dependencies from the offline cache, with Node 24.20.0:
  cd upstream && CYPRESS_INSTALL_BINARY=0 node ../runtime/yarn/package/bin/yarn.js install --immutable
Then see "Move to another computer" in docs/REFERENCE.md.
`)
const sums=[]
for(const name of fs.readdirSync(out).sort()){
 const hash=crypto.createHash('sha256')
 for await(const chunk of fs.createReadStream(path.join(out,name)))hash.update(chunk)
 sums.push(`${hash.digest('hex')}  ${name}`)
}
fs.writeFileSync(path.join(out,'SHA256SUMS.txt'),sums.join('\n')+'\n')
// Self-check: the bundle is complete, and the patch is exactly what is uncommitted here.
run('git',['bundle','verify',bundle])
if(patch.length)run('git',['apply','--binary','--check','-R',path.join(out,'uncommitted.patch')])
console.log(`Packed ${out}${scrubbed.length?`; scrubbed the MiKTeX token from ${scrubbed.join(', ')}`:''}`)
