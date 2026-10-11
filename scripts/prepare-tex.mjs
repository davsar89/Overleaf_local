import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const tex=path.join(root,'runtime/tex'),bin=path.join(tex,'texmfs/install/miktex/bin/x64')
const env={...process.env,LANG:'C',LC_ALL:'C',LC_CTYPE:'C',PATH:[bin,path.join(root,'runtime/perl/perl/bin'),path.join(root,'runtime/perl/c/bin'),process.env.SystemRoot+'/System32'].join(';')}
function run(exe,args,capture=false){const r=spawnSync(exe,args,{cwd:root,env,windowsHide:true,encoding:'utf8',maxBuffer:32*1024*1024,stdio:capture?'pipe':'inherit'});if(r.error||r.status!==0)throw r.error||Error(`${exe} failed: ${r.stderr||r.status}`);return r.stdout}
if(!fs.existsSync(bin)){
 const setup=path.join(root,'runtime/miktexsetup/miktexsetup_standalone.exe')
 const options=['--verbose','--package-set=basic',`--local-package-repository=${path.join(root,'downloads/miktex-repository')}`]
 run(setup,[...options,'download'])
 run(setup,[...options,`--portable=${tex}`,'--modify-path=no','--use-registry=no','install'])
}
const miktex=path.join(bin,'miktex.exe')
const installed=new Set(run(miktex,['packages','list','--template={id};{isInstalled}'],true).split(/\r?\n/).filter(s=>s.endsWith(';true')).map(s=>s.split(';')[0]))
const wanted=fs.readFileSync(path.join(root,'config/tex-packages.txt'),'utf8').split(/\r?\n/).filter(s=>s&&!s.startsWith('#')&&!installed.has(s))
if(wanted.length){const file=path.join(root,'downloads/missing-tex.txt');fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,wanted.join('\n'));run(miktex,['packages','install',`--package-id-file=${file}`])}
run(path.join(bin,'initexmf.exe'),['--set-config-value=[MPM]AutoInstall=1'])
run(miktex,['packages','check-update'])
run(process.execPath,['scripts/check-tex.mjs','--prime'])
run(process.execPath,['scripts/check-tex.mjs'])
const manifest=run(miktex,['packages','list','--template={id};{isInstalled};{version}'],true).split(/\r?\n/).filter(s=>s.includes(';true;'))
fs.writeFileSync(path.join(root,'config/tex-installed.csv'),manifest.join('\n')+'\n')
console.log(`Prepared ${manifest.length} installed packages. Full distribution updates are never run by compilation.`)
