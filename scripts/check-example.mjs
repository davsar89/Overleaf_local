import fs from 'node:fs'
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
const check=spawnSync(process.execPath,['scripts/check-existing.mjs',id],{windowsHide:true,stdio:'inherit'})
assert.equal(check.status,0,'Example project did not compile')
console.log(`Image example: ${base}/project/${id}`)
