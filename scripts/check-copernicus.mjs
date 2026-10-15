// Focused real-server regression: run after start.mjs --dev, or against a
// packaged app with OVERLEAF_CHECK_URL. Only creates disposable check projects.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {convertDocument, TEMPLATES} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const output=path.resolve(process.env.OVERLEAF_CHECK_OUTPUT||path.join(root,'.dev-profile/verification/copernicus'))
fs.mkdirSync(output,{recursive:true})
createRequire(import.meta.url)(path.join(root,'upstream/.pnp.cjs')).setup()
const require=createRequire(path.join(root,'upstream/services/web/package.json'))
const archiver=require('archiver'),yauzl=require('yauzl')
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784', cookies=new Map()
async function request(url,options={}){
 const r=await fetch(new URL(url,base),{...options,headers:{cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}})
 for(const c of r.headers.getSetCookie()){const p=c.split(';')[0],i=p.indexOf('=');cookies.set(p.slice(0,i),p.slice(i+1))}return r
}
const page=await request('/project');assert.equal(page.status,200)
const csrf=(await page.text()).match(/name="ol-csrfToken" content="([^"]+)"/)?.[1];assert(csrf)
const headers={'content-type':'application/json','x-csrf-token':csrf}
async function post(url,body){const r=await request(url,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(r.status,200,await r.clone().text());return r.json()}
async function upload(name,files){
 const zip=archiver('zip'),chunks=[],done=new Promise((resolve,reject)=>{zip.on('end',resolve);zip.on('error',reject)});zip.on('data',c=>chunks.push(c))
 for(const [name,text] of Object.entries(files))zip.append(text,{name})
 await zip.finalize();await done
 const body=new FormData();body.set('name',name+'.zip');body.set('qqfile',new Blob([Buffer.concat(chunks)]),name+'.zip')
 const r=await request('/project/new/upload',{method:'POST',headers:{'x-csrf-token':csrf},body});assert.equal(r.status,200)
 const result=await r.json();assert.equal(result.success,true);return result.project_id
}
async function file(id,name){
 const data=Buffer.from(await (await request(`/Project/${id}/download/zip`)).arrayBuffer())
 return new Promise((resolve,reject)=>yauzl.fromBuffer(data,{lazyEntries:true},(err,zip)=>{
  if(err)return reject(err)
  zip.on('entry',e=>e.fileName===name?zip.openReadStream(e,(err,stream)=>{if(err)return reject(err);const chunks=[];stream.on('data',c=>chunks.push(c)).on('error',reject).on('end',()=>{zip.close();resolve(Buffer.concat(chunks).toString('utf8'))})}):zip.readEntry())
  zip.on('end',()=>reject(Error(`Missing ${name}`)));zip.readEntry()
 }))
}
const state=async id=>(await request(`/project/${id}/journal-template`)).json()
const change=(id,template)=>post(`/project/${id}/journal-template`,{template,...(template==='agu'?{journal:'Geophysical Research Letters'}:{})})
async function compile(id,name,expectedFailure=false,expectBbl=true){
 const result=await post(`/project/${id}/compile`,{stopOnFirstError:true})
 fs.writeFileSync(path.join(output,name+'.json'),JSON.stringify(result,null,2))
 for(const f of result.outputFiles??[])if(['output.log','output.pdf','output.bbl'].includes(f.path)){
  const response=await request(f.url);assert.equal(response.status,200)
  fs.writeFileSync(path.join(output,name+path.extname(f.path)),Buffer.from(await response.arrayBuffer()))
 }
 const log=fs.readFileSync(path.join(output,name+'.log'),'utf8')
 if(expectedFailure){assert.notEqual(result.status,'success');assert.match(log,/Undefined control sequence/);console.log(`EXPECTED MANUAL-CONVERSION LIMIT ${name}`);return}
 assert.equal(result.status,'success',`Compilation failed: ${name}; see ${output}`)
 assert.doesNotMatch(log,/Citation .* undefined|There were undefined references|There were undefined citations|Undefined control sequence|LaTeX Error:/)
 if(expectBbl)assert.ok(result.outputFiles.some(f=>f.path==='output.bbl'))
 console.log(`PASS compile ${name}`)
}
const source=fs.readFileSync(path.join(root,'test/fixtures/copernicus/article.tex'),'utf8')
const bib=fs.readFileSync(path.join(root,'test/fixtures/references.bib'),'utf8')
const methods=fs.readFileSync(path.join(root,'test/fixtures/copernicus/methods.tex'),'utf8')
for(const journal of process.argv.includes('--review-cases-only')?[]:['gmd','acp']){
 const id=await upload(`Copernicus ${journal} verification`,{'README.txt':'Nested-path regression fixture.','paper/main.tex':source,'paper/references.bib':bib,'paper/sections/methods.tex':methods})
 const first=await change(id,journal);assert.equal(first.path,`paper/main_${journal}.tex`)
 assert.equal(await file(id,'paper/main.tex'),source)
 assert.equal((await state(id)).current.template,journal)
 for(const name of TEMPLATES[journal].files)assert.equal(await file(id,'paper/'+name),fs.readFileSync(path.join(root,'upstream/services/web/app/templates/journal-templates/copernicus',name),'utf8'))
 const converted=await file(id,first.path);fs.writeFileSync(path.join(output,journal+'.tex'),converted)
 assert.match(converted,/\\Author\[1\]\[ada@example.org\]\{Ada\}\{Lovelace\}/)
 await compile(id,journal)
 assert.equal((await change(id,journal)).unchanged,true)
 await change(id,'article');await compile(id,`${journal}-article`)
 await change(id,'agu');await compile(id,`${journal}-agu`)
 const second=await change(id,journal);assert.equal(second.created,false)
 assert.match(await file(id,second.path),/\\Author\[1\]\[ada@example.org\]\{Ada\}\{Lovelace\}/)
 await compile(id,`agu-${journal}`)
 const label=(await state(id)).lastChange;assert(label)
 await post(`/project/${id}/journal-template/revert`,{labelId:label.id})
 assert.equal(await file(id,first.path),converted)
 // GMD <-> ACP updates only journal markup and the required availability form.
 const other=journal==='gmd'?'acp':'gmd';await change(id,other);await compile(id,`${journal}-${other}`)
 assert.equal(await file(id,'paper/main.tex'),source)
 console.log(`PASS ${journal}: paths, support files, original preservation, round trips and History/revert`)
}
// Independent review regressions: preamble bibliography style, package options,
// author email, and an included appendix immediately after availability.
const edgeSource=source.replace('\\usepackage{authblk,graphicx,natbib,amsmath}',String.raw`\usepackage{authblk,graphicx,natbib,amsmath}
\usepackage[margin=2cm]{geometry}
\usepackage[colorlinks=true]{hyperref}
\usepackage{subcaption}
\bibliographystyle{abbrvnat}`).replace('\\bibliographystyle{plainnat}\n','').replace(/\\appendix[^]*?(?=\\section\*\{Author contributions\})/,'\\input{sections/appendix}\n')
for(const journal of ['gmd','acp']){
 const id=await upload(`Copernicus ${journal} review regressions`,{'main.tex':edgeSource,'references.bib':bib,'sections/methods.tex':methods,'sections/appendix.tex':'\\appendix\n\\section{Included appendix}\nUnchanged appendix text.\n\\begin{equation}M(t)=M(0).\\end{equation}\n'})
 const result=await change(id,journal)
 const converted=await file(id,result.path)
 assert.doesNotMatch(converted.slice(0,converted.indexOf('\\begin{document}')).replace(/^%.*$/gm,''),/\\(?:codedataavailability|authorcontribution|competinginterests)\{/)
 assert.match(converted,/\\section\*\{Data availability\}\s*The input data and outputs are archived with the cited research record\.\s*\\input\{sections\/appendix\}/)
 assert(result.warnings.some(w=>w.includes('boundary is uncertain')))
 await compile(id,`${journal}-preamble-and-appendix`)
 const back=await change(id,'article'),article=await file(id,back.path)
 assert.match(article,/^\\usepackage\[margin=2cm\]\{geometry\}$/m)
 assert.match(article,/^\\usepackage\[colorlinks=true\]\{hyperref\}$/m)
 assert.match(article,/^\\bibliographystyle\{abbrvnat\}$/m)
 await compile(id,`${journal}-restored-article-options`)
}
const numericSource=source.replace(',natbib','').replace('\\citet{einstein1905}; see also \\citep[e.g.][p.~2]{einstein1905}','\\cite{einstein1905}').replace('\\bibliographystyle{plainnat}','\\bibliographystyle{plain}')
for(const journal of ['gmd','acp']){
 const id=await upload(`Copernicus ${journal} numeric bibliography`,{'main.tex':numericSource,'references.bib':bib,'sections/methods.tex':methods})
 await change(id,journal);await compile(id,`${journal}-numeric-origin`)
 const back=await change(id,'article'),article=await file(id,back.path)
 assert.match(article,/^\\usepackage\[numbers\]\{natbib\}$/m)
 assert.match(article,/^\\bibliographystyle\{plain\}$/m)
 await compile(id,`${journal}-restored-numeric-article`)
}
// Text already conforms but support files are absent. Preserve an existing
// custom class and add only the four missing support files.
const normalized=convertDocument(source,{template:'gmd'}).text
const native=await upload('Copernicus missing support files',{'main_gmd.tex':normalized,'copernicus.cls':'% project-owned class\n','references.bib':bib,'sections/methods.tex':methods})
assert.equal((await state(native)).corrections.filter(c=>c.startsWith('Add missing')).length,4)
const repaired=await change(native,'gmd');assert(repaired.changes.some(c=>c.startsWith('Added')))
assert.equal(await file(native,'copernicus.cls'),'% project-owned class\n')
assert.equal(await file(native,'main_gmd.tex'),normalized)
assert.equal((await change(native,'gmd')).unchanged,true)
// No-op warnings survive the state endpoint, and no-op requests create no History label.
const warningsBefore = await state(native)
assert(warningsBefore.warnings.some(w=>w.includes('Included files')))
const noOp = await change(native,'gmd')
assert(noOp.unchanged)
assert(noOp.warnings.some(w=>w.includes('Included files')))
assert.deepEqual((await state(native)).lastChange,warningsBefore.lastChange)
// Native inputs exercise paths hidden by article-generated fixtures.
const nativeAgu=fs.readFileSync(path.join(root,'test/fixtures/copernicus/native-agu.tex'),'utf8')
const nativeGmd=fs.readFileSync(path.join(root,'test/fixtures/copernicus/native-gmd.tex'),'utf8')
for(const journal of ['gmd','acp']){
 const id=await upload(`Native AGU conversion ${journal}`,{'main.tex':nativeAgu,'references.bib':bib})
 const first=await change(id,journal),converted=await file(id,first.path)
 assert(converted.indexOf('\\end{abstract}')<converted.indexOf('\\section{Key Points}'))
 assert(converted.indexOf('\\section{Plain Language Summary}')<converted.indexOf('\\section{Conclusions}'))
 assert.match(converted,/\\begin\{acknowledgements\}/)
 await compile(id,`native-agu-${journal}`)
 await change(id,'agu');await compile(id,`native-agu-${journal}-agu`)
 assert.equal(await file(id,'main.tex'),nativeAgu)
 // Tools > Export with inline bibliography: the last compile's .bbl written in
 const exported=await post(`/project/${id}/journal-template/export`,{bbl:fs.readFileSync(path.join(output,`native-agu-${journal}-agu.bbl`),'utf8')})
 assert.equal(exported.path,'main_agu_submit.tex')
 assert.match(await file(id,exported.path),/^% \\bibliography\{references\} % replaced by the compiled bibliography for submission\n\\begin\{thebibliography\}/m)
 assert.match(await file(id,'main_agu.tex'),/^\\bibliography\{references\}$/m)
 const exportedText=await file(id,exported.path)
 const bbl=fs.readFileSync(path.join(output,`native-agu-${journal}-agu.bbl`),'utf8')
 assert.deepEqual(await post(`/project/${id}/journal-template/export`,{bbl}),exported)
 const overwrite=await request(`/project/${id}/journal-template/export`,{method:'POST',headers,body:JSON.stringify({bbl:bbl+'\n% changed bibliography'})})
 assert.equal(overwrite.status,409)
 assert.equal(await file(id,exported.path),exportedText)
 const standalone=await upload(`Inline bibliography ${journal} return`,{'main.tex':exportedText,...Object.fromEntries(TEMPLATES.agu.files.map(name=>[name,fs.readFileSync(path.join(root,'upstream/services/web/app/templates/journal-templates/agu',name),'utf8')]))})
 await compile(standalone,`inline-${journal}-agu`,false,false)
 const suffix=nativeGmd.replace('[gmd,manuscript]',`[${journal},manuscript]`).replace('[ada@example.org]{Ada}','[ada@example.org]()(Jr.){Ada}')
 const suffixId=await upload(`Native ${journal} suffix`,{'main.tex':suffix,'references.bib':bib})
 const back=await change(suffixId,'agu');assert.doesNotMatch((await file(suffixId,back.path)).replace(/^%.*$/gm,''),/\\Author\[/)
 await compile(suffixId,`native-${journal}-suffix-agu`)
}
const alias=nativeAgu.replace('\\correspondingauthor{Ada Lovelace}','\\correspondingauthor{A. Lovelace}')
const aliasId=await upload('Unmatched correspondence',{'main.tex':alias,'references.bib':bib})
const aliasResult=await change(aliasId,'gmd')
assert(aliasResult.warnings.some(w=>w.includes('did not exactly match')))
assert((await state(aliasId)).warnings.some(w=>w.includes('did not exactly match')))
assert((await file(aliasId,aliasResult.path)).includes('\\thanks{Correspondence requiring author matching:'))
await compile(aliasId,'unmatched-correspondence-gmd')
// Agreed limits are tested as failures, followed by manually corrected controls.
const citations='\\citeA{einstein1905} and \\cite<see>[p.~2]{einstein1905}.'
const included=nativeAgu.replace(/INTROTOKEN[^\n]*/, '\\input{citations}')
const includedId=await upload('Included citation limitation',{'main.tex':included,'citations.tex':citations,'references.bib':bib})
const includedResult=await change(includedId,'gmd')
assert(includedResult.warnings.some(w=>w.includes('Included files')))
assert.equal(await file(includedId,'citations.tex'),citations)
await compile(includedId,'included-citations-unsupported',true)
const includedFixed=await upload('Included citation manual control',{'main.tex':included,'citations.tex':'\\citet{einstein1905} and \\citep[see][p.~2]{einstein1905}.','references.bib':bib})
await change(includedFixed,'gmd');await compile(includedFixed,'included-citations-manual-control')
const chemistry=nativeGmd.replace('METHODSTOKEN','\\chem{CO_2} and \\unit{m} METHODSTOKEN')
const chemistryId=await upload('Copernicus command limitation',{'main.tex':chemistry,'references.bib':bib})
const chemistryResult=await change(chemistryId,'agu')
assert(chemistryResult.warnings.some(w=>w.includes('compilation may fail')))
await compile(chemistryId,'copernicus-commands-unsupported',true)
const chemistryFixed=await upload('Copernicus command manual control',{'main.tex':chemistry.replace('\\chem{CO_2}','\\ensuremath{\\mathrm{CO_2}}').replace('\\unit{m}','\\ensuremath{\\mathrm{m}}'),'references.bib':bib})
await change(chemistryFixed,'agu');await compile(chemistryFixed,'copernicus-commands-manual-control')
// Existing binary file/folder at the output name must never be overwritten.
const collision=await upload('Copernicus collision',{'main.tex':source,'references.bib':bib})
await post(`/project/${collision}/folder`,{name:'main_gmd.tex'})
const blocked=await request(`/project/${collision}/journal-template`,{method:'POST',headers,body:JSON.stringify({template:'gmd'})})
assert.equal(blocked.status,409);assert.equal(await file(collision,'main.tex'),source)
const bad=await request(`/project/${collision}/journal-template`,{method:'POST',headers,body:JSON.stringify({template:'unknown'})});assert.equal(bad.status,400)
console.log('PASS missing assets, project-owned files, collision protection and invalid input')
for(const kind of ['doc','folder']){
 const files={'main.tex':source,...(kind==='doc'?{'main_submit.tex':'Existing submission text must stay.'}:{'main_submit.tex/keep.txt':'Existing folder must stay.'})}
 const id=await upload(`Submission export ${kind} collision`,files)
 const response=await request(`/project/${id}/journal-template/export`,{method:'POST',headers,body:JSON.stringify({bbl:'\\begin{thebibliography}{1}\n\\bibitem{x} Test.\n\\end{thebibliography}'})})
 assert.equal(response.status,409)
 for(const [name,text]of Object.entries(files))assert.equal(await file(id,name),text)
}
console.log('PASS submission export preserves existing documents and folders')
const upper=await upload('Uppercase main document',{'MAIN.TEX':source})
assert.equal((await state(upper)).rootDocPath,'MAIN.TEX')
console.log('PASS root-document import ignores .tex folders and accepts uppercase extensions')
fs.writeFileSync(path.join(output,'result.txt'),'All Copernicus HTTP and compile checks passed.\n')
