// Git sync against the running app (OVERLEAF_CHECK_URL), with local repositories over file:// (no
// network). The project's folder is the working tree. Clone into the projects folder, edit and
// Sync, commits from elsewhere, a link, conflicts (keep mine / use theirs), deletes and renames,
// the 100 MB limit, a refusing hook, a repository's subfolder opened as a project (edits there are
// the project's; the repository's other files are never staged; commits made there are pushed),
// line endings .gitattributes asks for, a repository without remote, adding a remote with its own
// history, switching branch. Docs are edited through the document updater, as the editor does.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {request,post,pass,until,write,job,ok,paths,entity,setDoc,docText,remove,rename,mongo} from './check-client.mjs'
// outside this repository: a folder inside it would belong to its Git repository
const work=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-git-check-'))

// git outside the app, as a collaborator or the user's own Git tool
function sh(cwd,...args){
  const r=spawnSync('git',['-c','user.name=Collaborator','-c','user.email=c@example.org','-c','init.defaultBranch=main','-c','core.autocrlf=false',...args],{cwd,encoding:'utf8'})
  if(r.status!==0)throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}
// a bare "remote" and a collaborator's clone of it
function remote(name,files){
  const bare=path.join(work,name+'.git'),clone=path.join(work,name+'-collaborator')
  // HEAD named directly: Git before 2.28 (Ubuntu 20.04's 2.25) ignores init.defaultBranch
  sh(work,'init','--bare','-q',bare);sh(bare,'symbolic-ref','HEAD','refs/heads/main');sh(work,'clone','-q',bare,clone);sh(clone,'symbolic-ref','HEAD','refs/heads/main')
  if(files){write(clone,files);sh(clone,'add','-A');sh(clone,'commit','-qm','Start');sh(clone,'push','-q','-u','origin','HEAD:main')}
  return {bare,clone,url:pathToFileURL(bare).href}
}
const show=(bare,spec)=>sh(bare,'show',spec)
const sync=(project,body={})=>job(`/project/${project}/git/sync`,body)
const info=async project=>(await request(`/project/${project}/git?summary=1`)).json()
// the background check: commits the project doesn't have yet
const incoming=async project=>(await request(`/project/${project}/git/incoming`)).json()

const main='\\documentclass{article}\n\\title{Git check}\n\\begin{document}\n\\maketitle\n\\input{sec/intro}\n\\includegraphics{fig}\nLine A.\nLine B.\n\\end{document}\n'
const png=Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000','hex')
try{
  // ---- clone ----
  // data.csv is checked out with CRLF (.gitattributes): the project's copy differs from its blob
  const r1=remote('paper',{'main.tex':main,'sec/intro.tex':'Intro, with Windows line endings.\r\nSecond line.\r\n','latin1.tex':Buffer.from('Caf\xe9 \u00e0 la ligne.\n','latin1'),'formula.tex':'\\documentclass{standalone}\n\\begin{document}$x$\\end{document}\n','fig.png':png,'data.csv':'a,b\n1,2\n','.gitattributes':'*.csv text eol=crlf\n','.gitignore':'*.aux\n','.github/workflows/ci.yml':'on: push\n'})
  assert.equal((await job('/project/new/git-clone',{url:'https://user:secret@example.org/x.git'})).error.key,'git_error_token_in_url')
  const {projectId:p}=await ok('/project/new/git-clone',{url:r1.url})
  assert.deepEqual(await paths(p),['data.csv','fig.png','formula.tex','latin1.tex','main.tex','sec/intro.tex'])
  assert.equal((await entity(p,'main.tex')).id,(await entity(p,'main.tex')).rootDoc)
  const pf=(await info(p)).folder;assert.match(path.basename(pf),/^paper( \(\d+\))?$/);assert.equal(fs.realpathSync(sh(pf,'rev-parse','--show-toplevel')),fs.realpathSync(pf))
  pass('clone: into the projects folder, named after the repository; the project holds its files (not .gitignore, .github/), main.tex is the main document')

  // ---- edit, sync, push ----
  await setDoc(p,'main.tex',main.replace('Line A.','Line A, edited in the app.'))
  await setDoc(p,'latin1.tex','Café à la ligne, edited.\n')
  const summary=await info(p);assert.equal(summary.problem,null,JSON.stringify(summary.problem))
  assert.deepEqual(summary.changes.map(c=>c.status+' '+c.path).sort(),['M latin1.tex','M main.tex']);assert.equal(summary.message,'Edit latin1.tex, main.tex')
  let done=await ok(`/project/${p}/git/sync`,{message:'Edits from the app'});assert.equal(done.pushed,true)
  assert.match(show(r1.bare,'main:main.tex'),/Line A, edited in the app\./);assert.equal(show(r1.bare,'main~0').includes('Edits from the app'),true)
  assert.equal(spawnSync('git',['show','main:sec/intro.tex'],{cwd:r1.bare,encoding:'latin1'}).stdout,'Intro, with Windows line endings.\r\nSecond line.\r\n')
  assert.equal(spawnSync('git',['show','main:latin1.tex'],{cwd:r1.bare,encoding:'latin1'}).stdout,'Caf\xe9 \xe0 la ligne, edited.\n')
  assert.equal(show(r1.bare,'main:.gitignore'),'*.aux')
  pass('Sync commits and pushes the edits; the CRLF files are untouched (not listed), the Latin-1 file stays Latin-1, .gitignore stays')

  // ---- a collaborator's commit comes in ----
  sh(r1.clone,'pull','-q');write(r1.clone,{'sec/intro.tex':'Intro, rewritten by a collaborator.\r\n','sec/new.tex':'New section.\n'});sh(r1.clone,'add','-A');sh(r1.clone,'commit','-qm','Collaborator');sh(r1.clone,'push','-q')
  const news=await incoming(p);assert.equal(news.count,1,JSON.stringify(news));assert.deepEqual([news.commits[0].subject,news.commits[0].author,news.remote],['Collaborator','Collaborator','origin'])
  done=await ok(`/project/${p}/git/sync`);assert.equal(done.pulled,1);assert.equal((await incoming(p)).count,0)
  assert.equal(await docText(p,'sec/intro.tex'),'Intro, rewritten by a collaborator.\n');assert((await paths(p)).includes('sec/new.tex'))
  pass('the background check finds a collaborator\'s commit (subject, author); Sync brings it into the project, then nothing is new')

  // ---- a link committed elsewhere ----
  fs.writeFileSync(path.join(work,'target'),'main.tex')
  sh(r1.clone,'update-index','--add','--cacheinfo',`120000,${sh(r1.clone,'hash-object','-w',path.join(work,'target'))},link.tex`);sh(r1.clone,'checkout','--','link.tex');sh(r1.clone,'commit','-qm','Link');sh(r1.clone,'push','-q')
  await ok(`/project/${p}/git/sync`);assert(!(await paths(p)).includes('link.tex'))
  await setDoc(p,'latin1.tex','Café, edited again.\n');await ok(`/project/${p}/git/sync`)
  assert.match(sh(r1.bare,'ls-tree','main','link.tex'),/^120000 /)
  pass('a link committed elsewhere stays out of the project, and stays a link')

  // ---- conflicts ----
  for(const [resolve,mine,theirs] of [['mine','Line B, the app.','Line B, theirs.'],['theirs','Line B, the app again.','Line B, theirs too.']]){
    const expected=resolve==='mine'?mine:theirs
    sh(r1.clone,'pull','-q');write(r1.clone,{'main.tex':fs.readFileSync(path.join(r1.clone,'main.tex'),'utf8').replace(/Line B[^\n]*/,theirs)});sh(r1.clone,'commit','-qam','Theirs');sh(r1.clone,'push','-q')
    await setDoc(p,'main.tex',(await docText(p,'main.tex')).replace(/Line B[^\n]*/,mine))
    const clash=await ok(`/project/${p}/git/sync`);assert.deepEqual(clash.conflict,['main.tex'])
    done=await ok(`/project/${p}/git/sync`,{resolve});assert.equal(done.conflict,null);assert.equal(done.pushed,true)
    assert.match(await docText(p,'main.tex'),new RegExp(expected.replace('.','\\.')));assert.match(show(r1.bare,'main:main.tex'),new RegExp(expected.replace('.','\\.')))
  }
  pass('a conflict stops Sync with the file listed; "keep mine" and "use theirs" settle it and push')

  // ---- deletes and renames, both ways ----
  const figId=(await entity(p,'fig.png')).id
  await remove(p,'formula.tex');await rename(p,'sec/new.tex','renamed.tex')
  await ok(`/project/${p}/git/sync`)
  assert.throws(()=>show(r1.bare,'main:formula.tex'));assert.equal(show(r1.bare,'main:sec/renamed.tex'),'New section.')
  sh(r1.clone,'pull','-q');sh(r1.clone,'mv','fig.png','fig-renamed.png');sh(r1.clone,'commit','-qm','Rename');sh(r1.clone,'push','-q')
  await ok(`/project/${p}/git/sync`)
  assert((await paths(p)).includes('fig-renamed.png'));assert.equal((await entity(p,'fig-renamed.png')).id,figId)
  pass('deletes and renames reach the repository; a rename there keeps the project\'s file (same id)')

  // ---- limits and a refusing remote ----
  fs.writeFileSync(path.join(pf,'huge.pdf'),Buffer.alloc(101*1024*1024,1))
  let failed=await sync(p);assert.equal(failed.error?.key,'git_error_too_large',JSON.stringify(failed));assert.match(failed.error.detail,/huge\.pdf/)
  fs.rmSync(path.join(pf,'huge.pdf'));await until(async()=>!(await paths(p)).includes('huge.pdf'),'huge.pdf gone from the project')
  const hook=path.join(r1.bare,'hooks/pre-receive');fs.writeFileSync(hook,'#!/bin/sh\necho "No pushes today." >&2\nexit 1\n',{mode:0o755})
  await setDoc(p,'main.tex',(await docText(p,'main.tex'))+'\nAfter the hook.')
  failed=await sync(p);assert.equal(failed.error?.key,'git_error_rejected_by_remote',JSON.stringify(failed));assert.match(failed.error.detail,/No pushes today/);assert.equal(failed.error.committed,true)
  fs.rmSync(hook);done=await ok(`/project/${p}/git/sync`);assert.equal(done.pushed,true);assert.match(show(r1.bare,'main:main.tex'),/After the hook/)
  pass('a file over 100 MB is refused; a refusing hook keeps the commit local with its message; the next Sync pushes it')

  // ---- a repository's subfolder opened as a project ----
  const r2=remote('thesis',{'paper/main.tex':main.replace('\\input{sec/intro}\n','').replace('\\includegraphics{fig}\n',''),'paper/refs.bib':'@book{x}\n','code/run.py':'print(1)\n'})
  const folder=path.join(work,'thesis-mine');sh(work,'clone','-q',r2.bare,folder)
  const {projectId:q}=await ok('/project/new/open-folder',{path:path.join(folder,'paper')})
  assert.deepEqual(await paths(q),['main.tex','refs.bib'])
  const linked=await info(q);assert.deepEqual([linked.linked,linked.branch,linked.remote],[true,'main','origin'])
  await setDoc(q,'refs.bib','@book{y}\n')
  await ok(`/project/${q}/git/sync`)
  // in the folder with the user's line endings (Git for Windows: core.autocrlf)
  const inFolder=name=>fs.readFileSync(path.join(folder,name),'utf8').replaceAll('\r\n','\n')
  assert.equal(inFolder('paper/refs.bib'),'@book{y}\n');assert.equal(show(r2.bare,'main:paper/refs.bib'),'@book{y}');assert.equal(inFolder('code/run.py'),'print(1)\n')
  fs.appendFileSync(path.join(folder,'paper/main.tex'),'% edited outside\n');fs.appendFileSync(path.join(folder,'code/run.py'),'print(2)\n')
  await until(async()=>(await docText(q,'main.tex')).includes('% edited outside'),'the edit in the project')
  done=await ok(`/project/${q}/git/sync`);assert.equal(done.pushed,true)
  assert.match(show(r2.bare,'main:paper/main.tex'),/% edited outside/);assert.equal(show(r2.bare,'main:code/run.py'),'print(1)');assert.equal(sh(folder,'status','--porcelain'),'M code/run.py')
  sh(folder,'checkout','--','code/run.py')
  fs.appendFileSync(path.join(folder,'paper/refs.bib'),'@book{z}\n');sh(folder,'commit','-qm','Outside','--','paper/refs.bib')
  assert.equal((await incoming(q)).count,0);done=await ok(`/project/${q}/git/sync`);assert.equal(done.pushed,true);assert.match(show(r2.bare,'main:paper/refs.bib'),/@book\{z\}/)
  fs.appendFileSync(path.join(folder,'.git/info/exclude'),'plot.png\n');fs.writeFileSync(path.join(folder,'paper/plot.png'),png)
  await until(async()=>(await paths(q)).includes('plot.png'),'plot.png in the project')
  await ok(`/project/${q}/git/sync`);assert.throws(()=>show(r2.bare,'main:paper/plot.png'))
  pass('a repository\'s subfolder opens as a project: edits there reach it and Sync commits them; the repository\'s other files and the files it ignores are never staged; commits made there are pushed')
  // a file stored with other line endings than .gitattributes asks (committed before the rule): git
  // lists it as changed for good, once it compares the bytes (a newer mtime); Sync commits it as asked
  write(folder,{'paper/notes.tex':'Notes.\r\n'});sh(folder,'add','paper/notes.tex');sh(folder,'commit','-qm','Notes, CRLF')
  write(folder,{'.gitattributes':'*.tex text eol=lf\n'});sh(folder,'add','.gitattributes');sh(folder,'commit','-qm','Attributes')
  const later=new Date(Date.now()+5000);fs.utimesSync(path.join(folder,'paper/notes.tex'),later,later)
  assert.equal(sh(folder,'status','--porcelain','-uno'),'M paper/notes.tex') // trimmed: " M"
  await ok(`/project/${q}/git/sync`)
  assert.equal(sh(folder,'status','--porcelain','-uno'),'')
  assert.equal(spawnSync('git',['show','main:paper/notes.tex'],{cwd:r2.bare,encoding:'latin1'}).stdout,'Notes.\n');assert((await paths(q)).includes('notes.tex'))
  pass('a file stored with other line endings than .gitattributes asks: Sync commits it as asked')

  // ---- no remote, then a remote with its own history, then switching branch ----
  const {projectId:blank}=await ok('/project/new/git-clone',{url:remote('blank').url})
  assert.deepEqual(await paths(blank),[])
  // a project of its own: a copy of p (a copy isn't linked), then Set up Git without remote
  const copy=await (await post(`/project/${p}/clone`,{projectName:'Git check copy'})).json()
  assert.equal((await info(copy.project_id)).linked,false)
  assert.equal((await post(`/project/${copy.project_id}/git/setup`,{})).status,200)
  done=await ok(`/project/${copy.project_id}/git/sync`);assert.equal(done.remote,null);assert(done.changes.length>3)
  assert.equal((await post(`/project/${copy.project_id}/git/remote`,{url:r1.url})).status,200)
  failed=await sync(copy.project_id);assert.equal(failed.error?.key,'git_error_unrelated_histories',JSON.stringify(failed))
  done=await ok(`/project/${copy.project_id}/git/sync`,{allowUnrelated:true,resolve:'mine'});assert.equal(done.pushed,true)
  pass('an empty repository clones to an empty project; Set up Git commits without a remote; a remote with its own history is merged when asked, then pushed')
  sh(r1.clone,'pull','-q');sh(r1.clone,'switch','-q','-c','draft');write(r1.clone,{'draft.tex':'Draft only.\n'});sh(r1.clone,'add','-A');sh(r1.clone,'commit','-qm','Draft');sh(r1.clone,'push','-q','origin','draft')
  await ok(`/project/${p}/git/sync`)
  const listed=(await info(p)).branches // not origin/HEAD ("origin"), nor origin/main beside main
  assert(listed.includes('origin/draft')&&!listed.includes('origin')&&!listed.includes('origin/main'),listed.join())
  await ok(`/project/${p}/git/switch`,{branch:'origin/draft'})
  assert((await paths(p)).includes('draft.tex'));assert.equal((await info(p)).branch,'draft')
  pass('switching to a remote branch brings its files; the project then syncs that branch')
  assert.equal((await post(`/project/${p}/git/remote`,{name:'origin'})).status,200)
  done=await ok(`/project/${p}/git/sync`);assert.equal(done.remote,null)
  assert.equal((await post(`/project/${p}/git/unlink`,{})).status,200);assert.equal((await info(p)).linked,false)
  pass('removing the remote makes Sync commit only; Stop syncing unlinks')
  console.log('All Git checks passed')
  fs.rmSync(work,{recursive:true,force:true}) // kept after a failure, to look at
}finally{await mongo.close()}
