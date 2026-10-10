import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
createRequire(import.meta.url)(path.join(root,'upstream/.pnp.cjs')).setup()
await import(pathToFileURL(path.join(root,'upstream/.pnp.register.mjs')))
const {default:runner}=await import('../upstream/services/clsi/app/js/LocalCommandRunner.js')
const work=path.join(root,'.dev-profile/cancellation check é');fs.mkdirSync(work,{recursive:true})
fs.writeFileSync(path.join(work,'loop.tex'),'\\documentclass{article}\\begin{document}\\loop\\iftrue\\repeat\\end{document}')
const bin=path.join(root,'runtime/tex/texmfs/install/miktex/bin/x64')
const env={PATH:[bin,path.join(root,'runtime/perl/perl/bin'),process.env.SystemRoot+'/System32'].join(';'),LANG:'C'}
for(const action of ['cancel','timeout']){
 const start=Date.now()
 const result=new Promise(resolve=>{
  const pid=runner.run('desktop-cancel-check',[path.join(bin,'latexmk.exe'),'-pdf','-interaction=nonstopmode','loop.tex'],work,null,action==='timeout'?1200:60000,env,null,null,error=>resolve(error))
  if(action==='cancel')setTimeout(()=>runner.kill(pid,()=>{}),1200)
 })
 const error=await result;assert(error?.terminated,`${action}: ${error}`);assert(Date.now()-start<15000,action+' took too long')
 console.log(`PASS ${action}: stopped latexmk and the looping TeX child in ${Date.now()-start} ms`)
}
