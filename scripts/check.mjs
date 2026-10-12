import fs from 'node:fs'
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
// in place; the switch back writes main_article.tex; AGU again updates main_agu.tex after a History label;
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
assert.deepEqual(template.targets,{agu:{path:'main_agu.tex',exists:false,inPlace:false},article:{path:'main_article.tex',exists:false,inPlace:false}})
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
const toArticle=await templateSwitch({template:'article'});assert.deepEqual([toArticle.path,toArticle.created,toArticle.previous],['main_article.tex',true,'main_agu.tex'])
template=await templateState();assert.equal(template.rootDocPath,'main_article.tex');assert.equal(template.current.template,'article');assert.match(await projectFile('main_article.tex'),/^\\documentclass\{article\}$/m)
switched=await templateSwitch({template:'agu',journal:'Geophysical Research Letters'});assert.deepEqual([switched.path,switched.created,switched.previous],['main_agu.tex',false,'main_article.tex'])
template=await templateState();assert.equal(template.rootDocPath,'main_agu.tex');assert.equal(template.lastChange.description,'Standard article → AGU journal (Geophysical Research Letters) [main_agu.tex]')
assert.equal((await templatePost({labelId:'0123456789abcdef01234567'},'/revert')).status,404);assert.equal((await templatePost({labelId:'x'},'/revert')).status,400)
assert.equal((await templatePost({labelId:template.lastChange.id},'/revert')).status,200);assert.equal(await projectFile('main_agu.tex'),jgr)
template=await templateState();assert.equal(template.current.journal,'JGR: Space Physics')
assert.equal((await templatePost({labelId:template.lastChange.id},'/revert')).status,200);assert.equal(await projectFile('main_agu.tex'),agu)
template=await templateState();assert.equal(template.lastChange,null);assert.equal(await projectFile('main.tex'),original)
// main_article.tex replaced by a folder of that name: the switch back refuses to write over it
assert.equal((await request(`/project/${tid}/doc/${toArticle.docId}`,{method:'DELETE',headers:{'x-csrf-token':csrf}})).status,204)
assert.equal((await request(`/project/${tid}/folder`,{method:'POST',headers:json,body:JSON.stringify({name:'main_article.tex'})})).status,200)
const blocked=await templatePost({template:'article'});assert.equal(blocked.status,409);assert.match((await blocked.json()).message,/folder named main_article\.tex/)
template=await templateState();assert.equal(template.rootDocPath,'main_agu.tex');assert.equal(await projectFile('main_agu.tex'),agu)
const result={url:base,projectId:id,pdfBytes:bytes.length,zipBytes:zipBytes.length,passed:['no-login','redirects','csrf','origin','zip-import','nested-file-compile','pdf-download','zip-export','history','synctex','wordcount','latexindent','journal-template']}
fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
