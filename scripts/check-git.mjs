// Git sync against the running app (OVERLEAF_CHECK_URL), with local repositories over file:// (no
// network): clone, edit and Sync, commits from elsewhere, a link, conflicts (keep mine / use
// theirs), deletes and renames, the 100 MB limit, a refusing hook, a folder linked in place (with
// a subfolder, uncommitted changes, a clash with its own commit, an ignored file in the way), a
// repository without remote, adding a remote with its own history, switching branch. Docs are
// edited through the document updater, as the editor does.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
// outside this repository: a folder inside it would belong to its Git repository
const work=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-git-check-'))
createRequire(import.meta.url)(path.join(root,'upstream/.pnp.cjs')).setup()
const {MongoClient,ObjectId}=createRequire(path.join(root,'upstream/services/web/package.json'))('mongodb')
const host=JSON.parse(fs.readFileSync(path.join(root,'config/runtime.json'))).host // the services' address
const mongo=new MongoClient(`mongodb://${host}:27017/sharelatex?directConnection=true`);const db=mongo.db()
const cookies=new Map()
async function request(url,options={}){
  const response=await fetch(new URL(url,base),{...options,headers:{cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}})
  for(const cookie of response.headers.getSetCookie()){const pair=cookie.split(';')[0],i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1))}
  return response
}
const csrf=(await (await request('/project')).text()).match(/name="ol-csrfToken" content="([^"]+)"/)[1]
const post=(url,body)=>request(url,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)})
const pass=message=>console.log('PASS '+message)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))

// git outside the app, as a collaborator or the user's own Git tool
function sh(cwd,...args){
  const r=spawnSync('git',['-c','user.name=Collaborator','-c','user.email=c@example.org','-c','init.defaultBranch=main','-c','core.autocrlf=false',...args],{cwd,encoding:'utf8'})
  if(r.status!==0)throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}
const write=(dir,files)=>{for(const [name,content] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),content)}}
// a bare "remote" and a collaborator's clone of it
function remote(name,files){
  const bare=path.join(work,name+'.git'),clone=path.join(work,name+'-collaborator')
  sh(work,'init','--bare','-q',bare);sh(work,'clone','-q',bare,clone)
  if(files){write(clone,files);sh(clone,'add','-A');sh(clone,'commit','-qm','Start');sh(clone,'push','-q','origin','HEAD:main')}
  return {bare,clone,url:pathToFileURL(bare).href}
}
const show=(bare,spec)=>sh(bare,'show',spec)

// a job: POST, then the result (or the error)
async function job(url,body){
  const started=await post(url,body);const {jobId}=await started.json();assert(jobId,`${url}: ${started.status}`)
  for(;;){const state=await (await request(`/git/job/${jobId}`)).json();if(state.done)return state;await sleep(300)}
}
const ok=async(url,body)=>{const {result,error}=await job(url,body);assert(!error,`${url}: ${JSON.stringify(error)}`);return result}
const sync=(project,body={})=>job(`/project/${project}/git/sync`,body)
const info=async project=>(await request(`/project/${project}/git?summary=1`)).json()
// the background check: commits the project doesn't have yet
const incoming=async project=>(await request(`/project/${project}/git/incoming`)).json()

// the project's files, docs' text and ids (Mongo), edits through the document updater
const paths=async project=>(await (await request(`/project/${project}/entities`)).json()).entities.map(e=>e.path.slice(1)).sort()
async function entity(project,file){
  const walk=(folder,prefix)=>[...folder.docs.map(d=>[prefix+d.name,d._id,'doc']),...folder.fileRefs.map(f=>[prefix+f.name,f._id,'file']),...folder.folders.flatMap(f=>walk(f,prefix+f.name+'/'))]
  const p=await db.collection('projects').findOne({_id:new ObjectId(project)});const found=walk(p.rootFolder[0],'').find(([name])=>name===file)
  return found&&{id:String(found[1]),type:found[2],rootFolder:String(p.rootFolder[0]._id),rootDoc:String(p.rootDoc_id)}
}
const updater=`http://${host}:3003`
async function setDoc(project,file,text){
  const {id}=await entity(project,file)
  const r=await fetch(`${updater}/project/${project}/doc/${id}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({lines:text.split('\n'),source:'check',user_id:null,undoing:false})})
  assert(r.ok,await r.text())
}
const docText=async(project,file)=>(await (await fetch(`${updater}/project/${project}/doc/${(await entity(project,file)).id}`)).json()).lines.join('\n')
async function upload(project,name,bytes){
  const form=new FormData();form.set('name',name);form.set('qqfile',new Blob([bytes]),name)
  const r=await request(`/Project/${project}/upload?folder_id=${(await entity(project,'main.tex')).rootFolder}`,{method:'POST',headers:{'x-csrf-token':csrf},body:form})
  assert.equal(r.status,200,await r.text())
}
const remove=async(project,file)=>{const e=await entity(project,file);assert.equal((await request(`/project/${project}/${e.type}/${e.id}`,{method:'DELETE',headers:{'x-csrf-token':csrf}})).status,204)}
const rename=async(project,file,name)=>{const e=await entity(project,file);assert.equal((await post(`/project/${project}/${e.type}/${e.id}/rename`,{name})).status,204)}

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
  pass('clone: the project holds the repository\'s files (not .gitignore, .github/), main.tex is the main document')
  // a moved workspace: the state still names the app's repository at its old place
  {const {folder}=await info(p),stateFile=path.join(folder,'../..',`${p}.json`),state=fs.readFileSync(stateFile,'utf8')
  fs.writeFileSync(stateFile,JSON.stringify({...JSON.parse(state),worktree:path.join(work,'old-workspace',path.basename(folder))}))
  const moved=await info(p);fs.writeFileSync(stateFile,state)
  assert.equal(moved.problem,null,JSON.stringify(moved.problem));assert.equal(moved.folder,folder)}
  pass('the app\'s repository is found after the workspace moves')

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
  await upload(p,'huge.bin',Buffer.alloc(101*1024*1024,1))
  let failed=await sync(p);assert.equal(failed.error?.key,'git_error_too_large',JSON.stringify(failed));assert.match(failed.error.detail,/huge\.bin/)
  await remove(p,'huge.bin')
  const hook=path.join(r1.bare,'hooks/pre-receive');fs.writeFileSync(hook,'#!/bin/sh\necho "No pushes today." >&2\nexit 1\n',{mode:0o755})
  await setDoc(p,'main.tex',(await docText(p,'main.tex'))+'\nAfter the hook.')
  failed=await sync(p);assert.equal(failed.error?.key,'git_error_rejected_by_remote',JSON.stringify(failed));assert.match(failed.error.detail,/No pushes today/);assert.equal(failed.error.committed,true)
  fs.rmSync(hook);done=await ok(`/project/${p}/git/sync`);assert.equal(done.pushed,true);assert.match(show(r1.bare,'main:main.tex'),/After the hook/)
  pass('a file over 100 MB is refused; a refusing hook keeps the commit local with its message; the next Sync pushes it')

  // ---- a folder linked in place, the project in a subfolder ----
  const r2=remote('thesis',{'paper/main.tex':main.replace('\\input{sec/intro}\n','').replace('\\includegraphics{fig}\n',''),'paper/refs.bib':'@book{x}\n','code/run.py':'print(1)\n'})
  const folder=path.join(work,'thesis-mine');sh(work,'clone','-q',r2.bare,folder)
  const folderInfo=(await (await post('/project/new/git-folder-info',{path:path.join(folder,'paper')})).json()).info
  assert.equal(folderInfo.prefix,'paper/');assert.equal(folderInfo.branch,'main');assert.equal(folderInfo.remotes[0].name,'origin')
  assert.equal((await (await post('/project/new/git-folder-info',{path:work})).json()).info,null)
  const {projectId:q}=await ok('/project/new/open-git-folder',{path:path.join(folder,'paper')})
  assert.deepEqual(await paths(q),['main.tex','refs.bib'])
  assert.equal((await job('/project/new/open-git-folder',{path:path.join(folder,'paper')})).error.key,'git_error_already_linked')
  await setDoc(q,'refs.bib','@book{y}\n')
  await ok(`/project/${q}/git/sync`)
  // in the folder with the user's line endings (Git for Windows: core.autocrlf)
  const inFolder=name=>fs.readFileSync(path.join(folder,name),'utf8').replaceAll('\r\n','\n')
  assert.equal(inFolder('paper/refs.bib'),'@book{y}\n');assert.equal(show(r2.bare,'main:paper/refs.bib'),'@book{y}');assert.equal(inFolder('code/run.py'),'print(1)\n')
  fs.appendFileSync(path.join(folder,'paper/main.tex'),'% edited outside\n')
  failed=await sync(q);assert.equal(failed.error?.key,'git_error_uncommitted_changes');assert.match(failed.error.detail,/paper\/main\.tex/)
  sh(folder,'commit','-qam','Outside');assert.equal((await incoming(q)).commits[0]?.subject,'Outside');done=await ok(`/project/${q}/git/sync`)
  assert.match(await docText(q,'main.tex'),/% edited outside/);assert.equal(done.pushed,true)
  pass('a folder opens linked in place (subfolder paper/); Sync writes and commits there, stops on uncommitted changes, merges outside commits (which the check finds)')
  // the project's edit and a commit in the folder clash: the project keeps its text until settled
  await setDoc(q,'main.tex',(await docText(q,'main.tex')).replace('Line A.','Line A, the app.'))
  write(folder,{'paper/main.tex':inFolder('paper/main.tex').replace('Line A.','Line A, the folder.')});sh(folder,'commit','-qam','Folder')
  let clash=await ok(`/project/${q}/git/sync`);assert.deepEqual(clash.conflict,['paper/main.tex'])
  assert.match(await docText(q,'main.tex'),/Line A, the app\./)
  done=await ok(`/project/${q}/git/sync`,{resolve:'mine'});assert.equal(done.conflict,null)
  assert.match(inFolder('paper/main.tex'),/Line A, the app\./);assert.match(await docText(q,'main.tex'),/Line A, the app\./)
  // a file the folder ignores, where the project adds one: Sync stops, and neither side loses it
  fs.appendFileSync(path.join(folder,'.git/info/exclude'),'plot.png\n');fs.writeFileSync(path.join(folder,'paper/plot.png'),'mine')
  await upload(q,'plot.png',png)
  failed=await sync(q);assert.equal(failed.error?.key,'git_error_untracked_in_the_way',JSON.stringify(failed))
  assert((await paths(q)).includes('plot.png'));assert.equal(fs.readFileSync(path.join(folder,'paper/plot.png'),'utf8'),'mine')
  fs.rmSync(path.join(folder,'paper/plot.png'));await ok(`/project/${q}/git/sync`);assert.equal(show(r2.bare,'main:paper/plot.png').length>0,true)
  pass('a clash with a commit in the folder leaves the project\'s edit in place until settled; an ignored file in the way stops Sync, nothing lost')
  // a file stored with other line endings than .gitattributes asks (committed before the rule): git
  // lists it as changed for good, once it compares the bytes (a newer mtime); Sync commits it as asked
  write(folder,{'paper/notes.tex':'Notes.\r\n'});sh(folder,'add','paper/notes.tex');sh(folder,'commit','-qm','Notes, CRLF')
  write(folder,{'.gitattributes':'*.tex text eol=lf\n'});sh(folder,'add','.gitattributes');sh(folder,'commit','-qm','Attributes')
  const later=new Date(Date.now()+5000);fs.utimesSync(path.join(folder,'paper/notes.tex'),later,later)
  assert.equal(sh(folder,'status','--porcelain','-uno'),'M paper/notes.tex') // trimmed: " M"
  // a mode change (Linux: chmod +x) has the committed bytes too, but is a change: Sync stops
  if(process.platform!=='win32'){
    fs.chmodSync(path.join(folder,'paper/main.tex'),0o755)
    failed=await sync(q);assert.equal(failed.error?.key,'git_error_uncommitted_changes');assert.equal(failed.error.detail,'paper/main.tex')
    fs.chmodSync(path.join(folder,'paper/main.tex'),0o644)
  }
  await ok(`/project/${q}/git/sync`)
  assert.equal(sh(folder,'status','--porcelain','-uno'),'');assert.equal(sh(folder,'log','-1','--format=%s'),'Normalize line endings (.gitattributes)')
  assert.equal(spawnSync('git',['show','main:paper/notes.tex'],{cwd:r2.bare,encoding:'latin1'}).stdout,'Notes.\n');assert((await paths(q)).includes('notes.tex'))
  pass('a file stored with other line endings than .gitattributes asks: Sync commits it as asked, then goes on')

  // ---- no remote, then a remote with its own history, then switching branch ----
  const {projectId:blank}=await ok('/project/new/git-clone',{url:remote('blank').url})
  assert.deepEqual(await paths(blank),[])
  assert.equal((await post(`/project/${p}/git/setup`,{})).status,422) // already linked
  // a project of its own: a copy of p (a copy isn't linked), then Set up Git without remote
  const copy=await (await post(`/project/${p}/clone`,{projectName:'Git check copy'})).json()
  assert.equal((await info(copy.project_id)).linked,false)
  assert.equal((await post(`/project/${copy.project_id}/git/setup`,{})).status,200)
  done=await ok(`/project/${copy.project_id}/git/sync`);assert.equal(done.remote,null);assert(done.changes.length>3)
  assert.equal((await post(`/project/${copy.project_id}/git/remote`,{url:r1.url})).status,200)
  failed=await sync(copy.project_id);assert.equal(failed.error?.key,'git_error_unrelated_histories',JSON.stringify(failed))
  done=await ok(`/project/${copy.project_id}/git/sync`,{allowUnrelated:true,resolve:'mine'});assert.equal(done.pushed,true)
  pass('Set up Git commits without a remote; a remote with its own history is merged when asked, then pushed')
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
