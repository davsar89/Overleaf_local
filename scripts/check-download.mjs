import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
assert(process.env.OVERLEAF_TEX_ROOT,'Use a private test/installed TeX copy, not the distribution seed')
const bin=path.join(process.env.OVERLEAF_TEX_ROOT,'texmfs/install/miktex/bin/x64')
const work=path.join(root,'.dev-profile/download check é');fs.mkdirSync(work,{recursive:true})
fs.writeFileSync(path.join(work,'download.tex'),'\\documentclass{article}\n\\usepackage{tikzducks}\n\\begin{document}\\begin{tikzpicture}\\duck\\end{tikzpicture}\\end{document}\n')
const env={...process.env,LANG:'C',LC_ALL:'C',LC_CTYPE:'C',PATH:[bin,path.join(root,'runtime/perl/perl/bin'),process.env.SystemRoot+'/System32'].join(';')}
function compile(name,repository,installer){
 const r=spawnSync(path.join(bin,'pdflatex.exe'),[installer,'-interaction=nonstopmode','-halt-on-error','download.tex'],{cwd:work,env:{...env,MIKTEX_REPOSITORY:repository},windowsHide:true,encoding:'utf8',timeout:120000})
 fs.writeFileSync(path.join(work,name+'.log'),(r.stdout||'')+(r.stderr||'')+(r.error?.message||''));return r
}
const absent=spawnSync(path.join(bin,'kpsewhich.exe'),['--disable-installer','tikzducks.sty'],{env,encoding:'utf8',windowsHide:true})
assert(!absent.stdout.trim(),'tikzducks already installed; use a fresh private test copy')
function configure(key,value){const r=spawnSync(path.join(bin,'initexmf.exe'),[`--set-config-value=[MPM]${key}=${value}`],{env,windowsHide:true});assert.equal(r.status,0)}
const configPath=path.join(process.env.OVERLEAF_TEX_ROOT,'texmfs/config/miktex/config/miktex.ini')
const previous=fs.readFileSync(configPath)
try {
 configure('ProxyHost','127.0.0.1');configure('ProxyPort','9');configure('UseProxy','t')
 const unavailable=compile('unavailable','','--enable-installer');assert.notEqual(unavailable.status,0)
 assert.match(unavailable.stdout+unavailable.stderr,/download|connect|repository|127\.0\.0\.1|not found/i)
} finally { fs.writeFileSync(configPath,previous) }
const online=compile('download','','--enable-installer');assert.equal(online.status,0,online.stdout+online.stderr)
assert.equal(compile('cached-offline','http://127.0.0.1:9','--disable-installer').status,0)
console.log('PASS: useful network failure, automatic package download, cached offline compile.')
