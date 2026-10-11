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
const page=await request('/project');assert.equal(page.status,200);assert.equal(page.headers.get('x-overleaf-runtime'),'native-windows')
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
const result={url:base,projectId:id,pdfBytes:bytes.length,zipBytes:zipBytes.length,passed:['no-login','redirects','csrf','origin','zip-import','nested-file-compile','pdf-download','zip-export','history','synctex','wordcount','latexindent']}
fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
