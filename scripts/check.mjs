import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
const output=path.join(root,'.dev-profile/verification');fs.mkdirSync(output,{recursive:true})
const cookies=new Map()
async function request(url,options={}){
 const response=await fetch(new URL(url,base),{...options,headers:{cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}})
 for(const cookie of response.headers.getSetCookie()){const pair=cookie.split(';')[0],i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1))}
 return response
}
const page=await request('/project');assert.equal(page.status,200);assert.equal(page.headers.get('x-overleaf-runtime'),process.platform==='win32'?'native-windows':'native-linux')
const html=await page.text();assert(!html.includes('SITE IS CLOSED TO PUBLIC'))
const csrf=html.match(/name="ol-csrfToken" content="([^"]+)"/)?.[1];assert(csrf,'CSRF token')
for(const url of ['/','/launchpad','/login','/register','/logout'])assert.equal(new URL((await request(url)).url).pathname,'/project')
assert.equal((await request('/project/new',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403)
assert.equal((await fetch(base+'/project',{headers:{Origin:'https://example.org'}})).status,403)
createRequire(import.meta.url)(path.join(root,'upstream/.pnp.cjs')).setup()
const require=createRequire(path.join(root,'upstream/services/web/package.json')),archiver=require('archiver')
const zipPath=path.join(output,'native-check.zip')
const archive=archiver('zip'),zip=fs.createWriteStream(zipPath)
const zipped=new Promise((resolve,reject)=>{zip.on('close',resolve);archive.on('error',reject)})
archive.pipe(zip)
archive.append('\\documentclass{article}\n\\usepackage{amsmath,graphicx}\n\\begin{document}\n\\input{chapters/section}\n\\end{document}\n',{name:'main.tex'})
archive.append('\\section{Native multi-file project}\nWindows compilation and ZIP import.\\[ E=mc^2 \\]\n',{name:'chapters/section.tex'})
await archive.finalize();await zipped
const form=new FormData();form.set('name','Native import check.zip');form.set('qqfile',new Blob([fs.readFileSync(zipPath)],{type:'application/zip'}),'Native import check.zip')
const importedResponse=await request('/project/new/upload',{method:'POST',headers:{'x-csrf-token':csrf},body:form})
const imported=await importedResponse.json();assert.equal(imported.success,true,JSON.stringify(imported))
const id=imported.project_id
const compiledResponse=await request(`/project/${id}/compile`,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({stopOnFirstError:true})})
const compiled=await compiledResponse.json();fs.writeFileSync(path.join(output,'compile.json'),JSON.stringify(compiled,null,2));assert.equal(compiled.status,'success',JSON.stringify(compiled))
const pdf=compiled.outputFiles.find(file=>file.type==='pdf');assert(pdf)
const build=pdf.build||pdf.url.match(/\/build\/([^/]+)\//)?.[1];assert(build)
const downloaded=await request(`/download/project/${id}/build/${build}/output/output.pdf?compileGroup=standard`)
assert.match(downloaded.headers.get('content-type'),/application\/pdf/)
const bytes=Buffer.from(await downloaded.arrayBuffer());assert.equal(bytes.subarray(0,5).toString(),'%PDF-')
fs.writeFileSync(path.join(output,'native-check.pdf'),bytes)
const exported=await request(`/Project/${id}/download/zip`);assert.equal(exported.status,200)
const zipBytes=Buffer.from(await exported.arrayBuffer());assert.equal(zipBytes.subarray(0,2).toString(),'PK');fs.writeFileSync(path.join(output,'exported-project.zip'),zipBytes)
const flushed=await request(`/project/${id}/flush`,{method:'POST',headers:{'x-csrf-token':csrf}});assert.equal(flushed.status,200,await flushed.text())
const history=await request(`/project/${id}/updates`);assert.equal(history.status,200)
const historyBody=await history.json();fs.writeFileSync(path.join(output,'history.json'),JSON.stringify(historyBody,null,2));assert(historyBody.updates.length>0)
const synctex=await request(`/project/${id}/sync/code?file=chapters/section.tex&line=2&column=1&editorId=00000000-0000-0000-0000-000000000001&buildId=${build}`)
const syncBody=await synctex.text();assert.equal(synctex.status,200,syncBody);fs.writeFileSync(path.join(output,'synctex.json'),syncBody);assert(JSON.parse(syncBody).pdf.length>0,syncBody)
const position=JSON.parse(syncBody).pdf[0]
const reverse=await request(`/project/${id}/sync/pdf?page=${position.page}&h=${position.h}&v=${position.v}&editorId=00000000-0000-0000-0000-000000000001&buildId=${build}`)
assert.equal(reverse.status,200);assert((await reverse.json()).code.some(p=>p.file.endsWith('chapters/section.tex')))
const words=await request(`/project/${id}/wordcount?rootResourcePath=main.tex`);assert.equal(words.status,200);const wordCount=await words.json();assert(wordCount.texcount.textWords>0,JSON.stringify(wordCount))
// latexindent: the bundled copy, with the editor's 4-space indent, LF line endings and UTF-8 intact.
// Expected output recorded from latexindent 4.0.2 (item bodies align under the item text).
const indent=body=>request(`/project/${id}/latexindent`,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)})
const indented=await indent({text:'\\begin{itemize}\n\\item Café one\n\\begin{enumerate}\n\\item Nested two\n\\end{enumerate}\n\\end{itemize}\n',indent:'    '})
assert.equal(indented.status,200,await indented.clone().text())
assert.equal((await indented.json()).text,'\\begin{itemize}\n    \\item Café one\n          \\begin{enumerate}\n              \\item Nested two\n          \\end{enumerate}\n\\end{itemize}\n')
assert.equal((await indent({text:'x',indent:'x'})).status,400)
// Tools → Change template: article → AGU (GRL) writes main_agu.tex with its files and makes it the main
// document, main.tex untouched; an offline-bundled AGU compile with BibTeX; a journal change edits one line
// in place; the switch to the preprint writes main_arxiv.tex (arXiv's layout); AGU again updates main_agu.tex after a History label;
// two reverts bring main_agu.tex back; a folder in the way of a switch is refused.
const templateArchive=archiver('zip'),templateChunks=[],templateZipped=new Promise((resolve,reject)=>{templateArchive.on('end',resolve);templateArchive.on('error',reject)})
templateArchive.on('data',chunk=>templateChunks.push(chunk))
templateArchive.append('\\documentclass{article}\n\\usepackage{graphicx}\n\\usepackage{natbib}\n\\title{Template switch check}\n\\author{Ada Lovelace\\\\University of Bergen\\\\ada@uib.no}\n\\date{October 2026}\n\\begin{document}\n\\maketitle\n\\section{Introduction}\nUpwelling brings cold water up \\citep{einstein1905}.\n\\bibliographystyle{plainnat}\n\\bibliography{references}\n\\end{document}\n',{name:'main.tex'})
templateArchive.append(fs.readFileSync(path.join(root,'test/fixtures/references.bib')),{name:'references.bib'})
await templateArchive.finalize();await templateZipped
const templateForm=new FormData();templateForm.set('name','Template switch check.zip');templateForm.set('qqfile',new Blob([Buffer.concat(templateChunks)],{type:'application/zip'}),'Template switch check.zip')
const templateImport=await (await request('/project/new/upload',{method:'POST',headers:{'x-csrf-token':csrf},body:templateForm})).json();assert.equal(templateImport.success,true,JSON.stringify(templateImport))
const tid=templateImport.project_id,json={'content-type':'application/json','x-csrf-token':csrf},yauzl=require('yauzl')
const unzip=(buffer,name)=>new Promise((resolve,reject)=>yauzl.fromBuffer(buffer,{lazyEntries:true},(error,zip)=>{
 if(error)return reject(error)
 zip.on('entry',entry=>entry.fileName!==name?zip.readEntry():zip.openReadStream(entry,(error,stream)=>{if(error)return reject(error);const chunks=[];stream.on('data',chunk=>chunks.push(chunk)).on('error',reject).on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')))}))
 zip.on('end',()=>reject(Error(`${name} is not in the project zip`)));zip.readEntry()
}))
const projectFile=async name=>unzip(Buffer.from(await (await request(`/Project/${tid}/download/zip`)).arrayBuffer()),name)
const templateState=async()=>(await request(`/project/${tid}/journal-template`)).json()
const templatePost=(body,suffix='')=>request(`/project/${tid}/journal-template${suffix}`,{method:'POST',headers:json,body:JSON.stringify(body)})
const templateSwitch=async body=>{const r=await templatePost(body);assert.equal(r.status,200,await r.clone().text());return r.json()}
const original=await projectFile('main.tex')
let template=await templateState()
assert.equal(template.rootDocPath,'main.tex');assert.equal(template.current.template,'article');assert.equal(template.lastChange,null);assert(template.journals.includes('Geophysical Research Letters'))
assert.deepEqual(template.targets,{agu:{path:'main_agu.tex',exists:false,inPlace:false},article:{path:'main_arxiv.tex',exists:false,inPlace:false},gmd:{path:'main_gmd.tex',exists:false,inPlace:false},acp:{path:'main_acp.tex',exists:false,inPlace:false}})
assert.equal((await templatePost({template:'agu'})).status,400);assert.equal((await templatePost({template:'agu',journal:'Nature'})).status,400)
let switched=await templateSwitch({template:'agu',journal:'Geophysical Research Letters'})
assert(switched.changes.includes('Added agujournal2019.cls and trackchanges.sty'));assert.deepEqual([switched.path,switched.created,switched.previous],['main_agu.tex',true,'main.tex'])
// nothing was overwritten, so no label; the new file is the main document and follows AGU's template
template=await templateState();assert.equal(template.rootDocPath,'main_agu.tex');assert.equal(template.current.journal,'Geophysical Research Letters');assert.equal(template.lastChange,null);assert.deepEqual(template.corrections,[])
assert.equal(await projectFile('main.tex'),original)
const agu=await projectFile('main_agu.tex');assert.match(agu,/^\\documentclass\[draft\]\{agujournal2019\}$/m);assert.match(agu,/cold water up \\cite\{einstein1905\}\./)
const entities=(await (await request(`/project/${tid}/entities`)).json()).entities.map(entity=>entity.path);assert(entities.includes('/agujournal2019.cls')&&entities.includes('/trackchanges.sty'),JSON.stringify(entities))
// the compile uses the main document, main_agu.tex
const aguCompiled=await (await request(`/project/${tid}/compile`,{method:'POST',headers:json,body:JSON.stringify({stopOnFirstError:true})})).json();assert.equal(aguCompiled.status,'success',JSON.stringify(aguCompiled))
const aguLog=await (await request(aguCompiled.outputFiles.find(file=>file.path==='output.log').url)).text();fs.writeFileSync(path.join(output,'agu-switch.log'),aguLog)
assert.match(aguLog,/Document Class: agujournal2019/);assert.match(aguLog,/main_agu\.tex/);assert.doesNotMatch(aguLog,/undefined citations|Citation .* undefined/);assert(aguCompiled.outputFiles.some(file=>file.path==='output.bbl'))
switched=await templateSwitch({template:'agu',journal:'JGR: Space Physics'});assert.deepEqual([switched.path,switched.previous],['main_agu.tex',null])
const jgr=await projectFile('main_agu.tex'),aguLines=agu.split('\n');assert.deepEqual(jgr.split('\n').filter((line,i)=>line!==aguLines[i]),['\\journalname{JGR: Space Physics}'])
assert.deepEqual(await templateSwitch({template:'agu',journal:'JGR: Space Physics'}),{unchanged:true,changes:[],warnings:[]})
template=await templateState();assert.equal(template.lastChange.description,'AGU journal (Geophysical Research Letters) → AGU journal (JGR: Space Physics) [main_agu.tex]')
const toArticle=await templateSwitch({template:'article'});assert.deepEqual([toArticle.path,toArticle.created,toArticle.previous],['main_arxiv.tex',true,'main_agu.tex'])
template=await templateState();assert.equal(template.rootDocPath,'main_arxiv.tex');assert.equal(template.current.template,'article')
const preprint=await projectFile('main_arxiv.tex');for(const line of ['\\pdfoutput=1','\\documentclass{article}','\\usepackage[margin=2.5cm]{geometry}'])assert(preprint.split('\n').includes(line),line)
switched=await templateSwitch({template:'agu',journal:'Geophysical Research Letters'});assert.deepEqual([switched.path,switched.created,switched.previous],['main_agu.tex',false,'main_arxiv.tex'])
template=await templateState();assert.equal(template.rootDocPath,'main_agu.tex');assert.equal(template.lastChange.description,'Preprint (arXiv, ESSOAr) → AGU journal (Geophysical Research Letters) [main_agu.tex]')
assert.equal((await templatePost({labelId:'0123456789abcdef01234567'},'/revert')).status,404);assert.equal((await templatePost({labelId:'x'},'/revert')).status,400)
assert.equal((await templatePost({labelId:template.lastChange.id},'/revert')).status,200);assert.equal(await projectFile('main_agu.tex'),jgr)
template=await templateState();assert.equal(template.current.journal,'JGR: Space Physics')
assert.equal((await templatePost({labelId:template.lastChange.id},'/revert')).status,200);assert.equal(await projectFile('main_agu.tex'),agu)
template=await templateState();assert.equal(template.lastChange,null);assert.equal(await projectFile('main.tex'),original)
// main_arxiv.tex replaced by a folder of that name: the switch back refuses to write over it
assert.equal((await request(`/project/${tid}/doc/${toArticle.docId}`,{method:'DELETE',headers:{'x-csrf-token':csrf}})).status,204)
assert.equal((await request(`/project/${tid}/folder`,{method:'POST',headers:json,body:JSON.stringify({name:'main_arxiv.tex'})})).status,200)
const blocked=await templatePost({template:'article'});assert.equal(blocked.status,409);assert.match((await blocked.json()).message,/folder named main_arxiv\.tex/)
template=await templateState();assert.equal(template.rootDocPath,'main_agu.tex');assert.equal(await projectFile('main_agu.tex'),agu)
// Files and names. Helpers: a zip import from {path: text}, a compile, a project's file paths and name.
const crypto=await import('node:crypto'),sha256=data=>crypto.createHash('sha256').update(data).digest('hex')
async function importZip(name,files){
 const a=archiver('zip'),chunks=[],done=new Promise((resolve,reject)=>{a.on('end',resolve);a.on('error',reject)});a.on('data',chunk=>chunks.push(chunk))
 for(const [file,text] of Object.entries(files))a.append(text,{name:file})
 await a.finalize();await done
 const body=new FormData();body.set('name',name+'.zip');body.set('qqfile',new Blob([Buffer.concat(chunks)]),name+'.zip')
 const r=await (await request('/project/new/upload',{method:'POST',headers:{'x-csrf-token':csrf},body})).json();assert.equal(r.success,true,JSON.stringify(r));return r.project_id
}
const compile=async(project,options={stopOnFirstError:true})=>(await request(`/project/${project}/compile`,{method:'POST',headers:json,body:JSON.stringify(options)})).json()
const paths=async project=>(await (await request(`/project/${project}/entities`)).json()).entities.map(entity=>entity.path)
const nameOf=async project=>(await (await request('/user/projects')).json()).projects.find(p=>p._id===project).name
const rootOf=async project=>(await (await request(`/project/${project}/journal-template`)).json()).rootDocPath
const fileOf=async(project,name)=>unzip(Buffer.from(await (await request(`/Project/${project}/download/zip`)).arrayBuffer()),name)
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)) // a compile right after another is refused as too recent
// A new project's \title is LaTeX-safe: it compiles whatever the project is called.
for(const [name,title] of [['My_paper & 50% #1 {x} ~^ $','My\\_paper \\& 50\\% \\#1 \\{x\\} \\textasciitilde{}\\textasciicircum{} \\$'],['Étude naïve – Łęczyca','Étude naïve – Łeczyca'],['β-decay 🎓 中文','-decay']]){
 const created=await (await request('/project/new',{method:'POST',headers:json,body:JSON.stringify({projectName:name,template:'none'})})).json()
 const project=created.project_id;assert(project,JSON.stringify(created))
 assert(( await fileOf(project,'main.tex')).includes(`\\title{${title}}`),name)
 const c=await compile(project);assert.equal(c.status,'success',`${name}: ${JSON.stringify(c)}`)
}
// pdfTeX compresses at level 3, not 9 (LatexRunner): a document reports the level it ran at. A
// latexmkrc that sets its own pdflatex command keeps it, and with it pdfTeX's 9.
const levelDoc='\\documentclass{article}\\begin{document}x\\typeout{compress level \\the\\pdfcompresslevel}\\end{document}\n'
async function compressLevel(files){
 const c=await compile(await importZip('Compression',files));assert.equal(c.status,'success',JSON.stringify(c))
 return (await (await request(c.outputFiles.find(file=>file.path==='output.log').url)).text()).match(/^compress level (\d+)$/m)?.[1]
}
assert.equal(await compressLevel({'main.tex':levelDoc}),'3')
assert.equal(await compressLevel({'main.tex':levelDoc,latexmkrc:"$pdflatex = 'pdflatex -file-line-error %O %S';\n"}),'9')
// No upload size limit: 120 MB (over web's and history-v1's former 50 MB) into a folder, back byte for
// byte, and a compile with it present (clsi copies it). A file with a folder path lands in that folder
// (Windows built the path with \, so the upload failed).
const big=crypto.randomBytes(120*1024*1024),folder=await (await request(`/project/${id}/folder`,{method:'POST',headers:json,body:JSON.stringify({name:'data'})})).json()
const upload=async(name,data,relativePath)=>{const body=new FormData();body.set('name',name);if(relativePath)body.set('relativePath',relativePath);body.set('qqfile',new Blob([data]),name);const r=await request(`/Project/${id}/upload?folder_id=${folder._id}`,{method:'POST',headers:{'x-csrf-token':csrf},body});assert.equal(r.status,200,await r.clone().text());return r.json()}
const bigFile=await upload('big.bin',big)
assert.equal(sha256(Buffer.from(await (await request(`/project/${id}/file/${bigFile.entity_id}`)).arrayBuffer())),sha256(big))
await upload('x.txt','in a folder','sub/dir/x.txt');assert((await paths(id)).includes('/data/sub/dir/x.txt'))
await pause(2000);assert.equal((await compile(id)).status,'success')
// No project text cap: 9.5 MB of text docs compile (web refused more than 7 MB of characters), and
// Make a copy below copies them (document-updater refused a structure update over 8 MiB).
for(let i=1;i<=5;i++)await upload(`notes${i}.tex`,`% ${'x'.repeat(1900000)}\n`)
await pause(2000);{const c=await compile(id);assert.equal(c.status,'success',JSON.stringify(c).slice(0,500))}
// Subfolder sources are not compile output (Windows listed chapters\section.tex), on a second compile too.
await pause(2000);const again=await compile(id,{incrementalCompilesEnabled:true});assert.equal(again.status,'success');assert(!again.outputFiles.some(file=>file.path.includes('section.tex')),JSON.stringify(again.outputFiles.map(f=>f.path)))
// Open folder: a folder on disk becomes a project named after it and stays its folder (check-folder.mjs
// checks the sync). Build files, .git, data and names the import can't keep stay out; a folder with no
// .tex file, or no folder, is refused, with no project left behind.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')
const work=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-check-'))
async function openFolder(name,files){
 const dir=path.join(work,name);for(const [p,data] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),data)}
 const {jobId}=await (await request('/project/new/open-folder',{method:'POST',headers:json,body:JSON.stringify({path:dir})})).json()
 for(;;){const state=await (await request(`/git/job/${jobId}`)).json();if(state.done)return state;await pause(200)}
}
const projectCount=async()=>(await (await request('/user/projects')).json()).projects.length
const folderImport=await openFolder('Folder import check',{'main.tex':'\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\input{sec/a}\n\\includegraphics[width=1cm]{fig/x}\n\\end{document}\n','sec/a.tex':'Imported from a folder.\n','fig/x.png':png,'data/run.mat':big.subarray(0,1024),...(process.platform==='win32'?{}:{'notes/a:b.tex':'x\n'}),'main.aux':'\\relax\n','.git/config':'[core]\n'})
assert(!folderImport.error,JSON.stringify(folderImport));const fid=folderImport.result.projectId
assert.match(await nameOf(fid),/^Folder import check( \(\d+\))?$/);assert.equal(await rootOf(fid),'main.tex')
assert.deepEqual((await paths(fid)).sort(),['/fig/x.png','/main.tex','/sec/a.tex'])
assert.equal((await compile(fid)).status,'success')
const before=await projectCount()
assert.equal((await openFolder('No tex',{'notes.txt':'x'})).error.key,'folder_has_no_tex_file')
assert.equal((await openFolder('Missing',{})).error.key,'folder_not_found')
assert.equal(await projectCount(),before)
// The main document moved on disk into an archive folder (git mv main.tex old/) stops being the
// main one: the folder sync moves the doc, and the automatic choice replaces it.
const draft=title=>`\\documentclass{article}\n\\title{${title}}\n\\begin{document}\n\\maketitle\n${'Text. '.repeat(500)}\n\\end{document}\n`
const moved=(await openFolder('Archive check',{'main.tex':draft('Main'),'draft.tex':draft('Draft')})).result.projectId
assert.equal(await rootOf(moved),'main.tex')
fs.mkdirSync(path.join(work,'Archive check','old'));fs.renameSync(path.join(work,'Archive check','main.tex'),path.join(work,'Archive check','old','main.tex'))
await request(`/project/${moved}`) // opening the project syncs its folder
for(let i=0;i<100&&(await rootOf(moved))!=='draft.tex';i++)await pause(200)
assert.deepEqual((await paths(moved)).sort(),['/draft.tex','/old/main.tex']);assert.equal(await rootOf(moved),'draft.tex')
// Make a copy (Windows: \main.tex broke the folder structure, so every copy failed).
const copy=await (await request(`/Project/${id}/clone`,{method:'POST',headers:json,body:JSON.stringify({projectName:'Copy check'})})).json()
assert.deepEqual((await paths(copy.project_id)).sort(),(await paths(id)).sort());await pause(1000);assert.equal((await compile(copy.project_id)).status,'success')
// Deleting a folder with a file in it reaches History (Windows sent \gone\a.tex and the history queue stopped).
const gone=await (await request(`/project/${fid}/folder`,{method:'POST',headers:json,body:JSON.stringify({name:'gone'})})).json()
assert.equal((await request(`/project/${fid}/doc`,{method:'POST',headers:json,body:JSON.stringify({name:'a.tex',parent_folder_id:gone._id})})).status,200)
const flush=async project=>assert.equal((await request(`/project/${project}/flush`,{method:'POST',headers:{'x-csrf-token':csrf}})).status,200)
await flush(fid);assert.equal((await request(`/project/${fid}/folder/${gone._id}`,{method:'DELETE',headers:{'x-csrf-token':csrf}})).status,204)
assert.equal((await request(`/project/${fid}/doc`,{method:'POST',headers:json,body:JSON.stringify({name:'after.tex'})})).status,200);await flush(fid)
const latest=(await (await request(`/project/${fid}/updates`)).json()).updates[0].toV
const versionZip=Buffer.from(await (await request(`/project/${fid}/version/${latest}/zip`)).arrayBuffer())
await unzip(versionZip,'after.tex');await assert.rejects(unzip(versionZip,'gone/a.tex'))
// Stop in a project with a folder (Windows: unlink of the folder failed and the compile gave a server error).
const loop=await importZip('Stop check',{'main.tex':'\\documentclass{article}\n\\begin{document}\n\\input{chapters/loop}\n\\end{document}\n','chapters/loop.tex':'\\def\\x{\\x}\\x\n'})
const looping=compile(loop).catch(error=>({status:String(error)}));await pause(4000)
assert.equal((await request(`/project/${loop}/compile/stop`,{method:'POST',headers:{'x-csrf-token':csrf}})).status,200);assert.equal((await looping).status,'terminated')
// Zip import: the main document is the full document, not a standalone figure or a small formula
// file at the top (TexStructure.pickRootDoc)
assert.equal(await rootOf(await importZip('Main document check',{'formula.tex':'\\documentclass{article}\n\\begin{document}\n$E=mc^2$\n\\end{document}\n','paper/ms.tex':'\\documentclass{article}\n\\title{Waves}\n\\begin{document}\n\\maketitle\n\\input{sections/intro}\n'+'Text. '.repeat(1500)+'\n\\end{document}\n','paper/sections/intro.tex':'Intro.\n'})),'paper/ms.tex')
// A full document at the top beats a standalone figure in a folder (Windows counted every file at
// depth 1); a tab in the \title doesn't fail the import; a name Windows forbids is imported cleaned; and such a name is refused.
assert.equal(await rootOf(await importZip('Depth check',{'paper.tex':'\\documentclass{article}\n\\begin{document}\n'+'Text. '.repeat(1500)+'\n\\end{document}\n','figures/plot.tex':'\\documentclass{standalone}\n\\begin{document}x\\end{document}\n'})),'paper.tex')
assert.match(await nameOf(await importZip('Tab check',{'main.tex':'\\documentclass{article}\n\\title{Tab\tcheck}\n\\begin{document}x\\end{document}\n'})),/^Tab check( \(\d+\))?$/) // (2) on a rerun
const colon=await importZip('Colon check',{'main.tex':'\\documentclass{article}\n\\begin{document}x\\end{document}\n','notes/draft: v2.tex':'Cleaned.\n'}) // not first: archiver drops a leading "word:" as a drive
assert((await paths(colon)).includes('/notes/draft_ v2.tex'));assert.equal((await compile(colon)).status,'success')
assert.equal((await request(`/project/${colon}/doc`,{method:'POST',headers:json,body:JSON.stringify({name:'a:b.tex'})})).status,400)
const result={url:base,projectId:id,pdfBytes:bytes.length,zipBytes:zipBytes.length,passed:['no-login','redirects','csrf','origin','zip-import','nested-file-compile','pdf-download','zip-export','history','synctex','wordcount','latexindent','journal-template','safe-title','pdf-compression','no-size-limit','folder-upload','subfolder-compile','open-folder','make-a-copy','folder-delete-history','stop','zip-names']}
fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
