import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const id=process.argv[2];assert.match(id||'',/^[0-9a-f]{24}$/)
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
const page=await fetch(base+`/project/${id}`)
assert.equal(page.status,200)
assert.equal(new URL(page.url).pathname,`/project/${id}`)
const html=await page.text(),csrf=html.match(/name="ol-csrfToken" content="([^"]+)"/)?.[1]
assert(csrf)
const cookie=page.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
const request=(url,options={})=>fetch(base+url,{...options,headers:{cookie,'x-csrf-token':csrf,...options.headers}})
const response=await request(`/project/${id}/compile`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({stopOnFirstError:true})})
const compile=await response.json();assert.equal(compile.status,'success',JSON.stringify(compile))
const pdf=compile.outputFiles.find(f=>f.type==='pdf');assert(pdf)
const download=await request(`/download/project/${id}/build/${pdf.build}/output/output.pdf?compileGroup=standard`)
const bytes=Buffer.from(await download.arrayBuffer());assert.equal(bytes.subarray(0,5).toString(),'%PDF-')
const history=await request(`/project/${id}/updates`);assert.equal(history.status,200)
assert((await history.json()).updates.length>0)
const words=await request(`/project/${id}/wordcount?rootResourcePath=main.tex`)
assert.equal(words.status,200);const wordCount=await words.json();assert(wordCount.texcount.textWords>0,JSON.stringify(wordCount))
const otherSession=await fetch(base+`/project/${id}`);assert.equal(otherSession.status,200)
assert.equal(new URL(otherSession.url).pathname,`/project/${id}`)
await otherSession.body.cancel()
const output=path.resolve('.dev-profile/verification');fs.mkdirSync(output,{recursive:true})
fs.writeFileSync(path.join(output,`existing-${id}.pdf`),bytes)
console.log(JSON.stringify({projectId:id,pdfBytes:bytes.length,compile:'success',history:true,secondSession:true,textWords:wordCount.texcount.textWords}))
