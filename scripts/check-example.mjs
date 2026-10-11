import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
const page=await fetch(base+'/project'),html=await page.text()
const cookie=page.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
const csrf=html.match(/name="ol-csrfToken" content="([^"]+)"/)?.[1];assert(csrf)
const request=(url,options={})=>fetch(base+url,{...options,headers:{cookie,'x-csrf-token':csrf,...options.headers}})
const created=await request('/project/new',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({projectName:'Local images example',template:'example'})})
assert.equal(created.status,200,await created.clone().text())
const {project_id:id}=await created.json();assert(id)
const output=path.resolve('.dev-profile/verification');fs.mkdirSync(output,{recursive:true})
const zip=await request(`/Project/${id}/download/zip`);assert.equal(zip.status,200)
const zipPath=path.join(output,'image-example.zip');fs.writeFileSync(zipPath,Buffer.from(await zip.arrayBuffer()))
const listing=spawnSync('tar.exe',['-tf',zipPath],{windowsHide:true,encoding:'utf8'})
assert.equal(listing.status,0,listing.stderr)
for(const file of ['main.tex','sample-eps.eps','sample-pdf.pdf','sample-png.png'])assert(listing.stdout.split(/\r?\n/).includes(file),`Missing starter file: ${file}`)
const flush=await request(`/project/${id}/flush`,{method:'POST'});assert.equal(flush.status,200);await flush.body.cancel()
// EPS preview: the converted page must keep the EPS %%BoundingBox (0 0 171 114 pt).
const eps=fs.readFileSync('upstream/services/web/app/templates/project_files/example-project-sp/sample-eps.eps')
const epsHash=crypto.createHash('sha1').update(`blob ${eps.length}\0`).update(eps).digest('hex')
const epsPdf=await request(`/project/${id}/blob/${epsHash}/pdf`);assert.equal(epsPdf.status,200)
assert.equal(epsPdf.headers.get('content-type'),'application/pdf')
const epsPdfBytes=Buffer.from(await epsPdf.arrayBuffer());assert.equal(epsPdfBytes.subarray(0,5).toString('latin1'),'%PDF-')
const epsPdfPath=path.join(output,'sample-eps-preview.pdf');fs.writeFileSync(epsPdfPath,epsPdfBytes)
const info=spawnSync(path.resolve('runtime/tex/texmfs/install/miktex/bin/x64/pdfinfo.exe'),[epsPdfPath],{windowsHide:true,encoding:'utf8'})
assert.equal(info.status,0,info.stderr);assert.match(info.stdout,/^Pages:\s+1$/m);assert.match(info.stdout,/^Page size:\s+171 x 114 pts/m)
const check=spawnSync(process.execPath,['scripts/check-existing.mjs',id],{windowsHide:true,stdio:'inherit'})
assert.equal(check.status,0,'Example project did not compile')
console.log(`Image example: ${base}/project/${id}`)
