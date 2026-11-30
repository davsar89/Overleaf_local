// Regression checks against a running isolated development/test instance.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
const cookies=new Map()
async function request(url,options={}) {
  const response=await fetch(new URL(url,base),{...options,headers:{cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}})
  for(const cookie of response.headers.getSetCookie()){const [pair]=cookie.split(';');const i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1))}
  assert(response.ok,`${url}: ${response.status} ${response.ok?'':await response.text()}`)
  return response
}
const html=await (await request('/project')).text()
const csrf=html.match(/name="ol-csrfToken" content="([^"]+)"/)?.[1];assert(csrf)
const json={'content-type':'application/json','x-csrf-token':csrf}
const post=async(url,body)=>(await request(url,{method:'POST',headers:json,body:JSON.stringify(body)})).json()
const work=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-main-check-'))
// New project > Open folder, on a folder of these files, all saved at the same time (the newest of
// two equal candidates would be the main document)
async function openFolder(name,files){
  const dir=path.join(work,name),time=new Date('2026-01-01')
  for(const [p,data] of Object.entries(files)){const file=path.join(dir,p);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data);fs.utimesSync(file,time,time)}
  const {jobId}=await post('/project/new/open-folder',{path:dir})
  for(;;){const job=await (await request(`/git/job/${jobId}`)).json();if(job.done){assert(!job.error,JSON.stringify(job.error));return job.result.projectId}await new Promise(resolve=>setTimeout(resolve,200))}
}
const state=async id=>(await request(`/project/${id}/journal-template`)).json()
const tex=(title,text)=>`\\documentclass{article}\n\\title{${title}}\n\\author{Test Author}\n\\begin{document}\n\\maketitle\n\\begin{abstract}Summary.\\end{abstract}\n\\section{Introduction}\n${text}\n\\end{document}\n`
const main=tex('MANUSCRIPT CURRENT','This is the full manuscript.')
const supplement=tex('SUPPLEMENT ONLY','Supplementary findings. '.repeat(500))
const files={'study_full.tex':main,'study_supplementary.tex':supplement,'broken.tex':tex('BROKEN DOCUMENT',String.raw`\undefinedCommand`)}
const id=await openFolder('Main document regression',files)
assert.equal((await state(id)).rootDocPath,'study_full.tex')
async function compile(project,options={}){return post(`/project/${project}/compile`,{stopOnFirstError:true,...options})}
async function pdfText(project,result){
  assert.equal(result.status,'success',JSON.stringify(result))
  const file=result.outputFiles.find(f=>f.path==='output.pdf');assert(file)
  const pdf=path.join(work,`${project}.pdf`)
  const download=await request(`/download/project/${project}/build/${file.build}/output/output.pdf?compileGroup=standard`)
  fs.writeFileSync(pdf,Buffer.from(await download.arrayBuffer()))
  return execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'})
}
assert.match(await pdfText(id,await compile(id)),/MANUSCRIPT CURRENT/)
const conversion=await post(`/project/${id}/journal-template`,{template:'gmd'})
assert.equal(conversion.path,'study_full_gmd.tex')
assert.equal((await state(id)).rootDocPath,conversion.path)
assert.match(await pdfText(id,await compile(id)),/MANUSCRIPT CURRENT/)
const broken=await openFolder('Repeated failure regression',{'main.tex':tex('BROKEN DOCUMENT',String.raw`\undefinedCommand`)})
for(let run=0;run<2;run++){
  const result=await compile(broken)
  assert.notEqual(result.status,'success')
  assert(!result.outputFiles.some(f=>f.path==='output.pdf'))
  const log=result.outputFiles.find(f=>f.path==='output.log');assert(log,`run ${run}: missing diagnostic log`)
  const text=await (await request(log.url)).text()
  assert.match(text,/Undefined control sequence/)
}
assert.match(await pdfText(id,await compile(id)),/MANUSCRIPT CURRENT/)
const early=await openFolder('Compiler startup failure',{'main.tex':main,'.latexmkrc':'die "Regression: compiler setup failed\\n";\n'})
const earlyResult=await compile(early)
assert.notEqual(earlyResult.status,'success')
assert(earlyResult.outputFiles.some(f=>/output\.(stdout|stderr)/.test(f.path)))
let originalId
if(process.argv[2]){
  const folder=path.resolve(process.argv[2]);const original={}
  for(const name of fs.readdirSync(folder)) if(/\.(tex|bib|cls|sty|png|bst|cfg)$/i.test(name)) original[name]=fs.readFileSync(path.join(folder,name))
  originalId=await openFolder('Original folder import regression',original)
  assert.equal((await state(originalId)).rootDocPath,process.argv[3]) // the main document it must get
}
console.log(JSON.stringify({projectId:id,editor:`${base}/project/${id}`,originalId,earlyFailureId:early,checks:'open folder, main PDF content, GMD conversion, repeated compile diagnostics, recovery, startup failure',pdfChecks:work}))
