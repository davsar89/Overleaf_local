// The running app (OVERLEAF_CHECK_URL) as check-folder.mjs and check-git.mjs drive it: a session,
// the jobs of the folder and Git routes, the project's entities (Mongo), docs through the document
// updater, and an editor over the WebSocket, as the browser has.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
export const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
createRequire(import.meta.url)(path.join(root,'upstream/.pnp.cjs')).setup()
const {MongoClient,ObjectId}=createRequire(path.join(root,'upstream/services/web/package.json'))('mongodb')
const realtime=createRequire(path.join(root,'upstream/services/real-time/package.json'))
const io=realtime('socket.io-client'),WebSocket=createRequire(realtime.resolve('socket.io-client'))('ws')
// the services' address: start.mjs --dev's beside an installed app (OVERLEAF_INTERNAL_HOST)
const host=process.env.OVERLEAF_INTERNAL_HOST||JSON.parse(fs.readFileSync(path.join(root,'config/runtime.json'))).host
export const mongo=new MongoClient(`mongodb://${host}:27017/sharelatex?directConnection=true`);const db=mongo.db()
const cookies=new Map(),cookie=()=>[...cookies].map(([k,v])=>`${k}=${v}`).join('; ')
export async function request(url,options={}){
  const response=await fetch(new URL(url,base),{...options,headers:{cookie:cookie(),...options.headers}})
  for(const set of response.headers.getSetCookie()){const pair=set.split(';')[0],i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1))}
  return response
}
export const csrf=(await (await request('/project')).text()).match(/name="ol-csrfToken" content="([^"]+)"/)[1]
export const post=(url,body)=>request(url,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)})
export const pass=message=>console.log('PASS '+message)
export const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function until(check,what,ms=10000){
  for(const end=Date.now()+ms;;await sleep(100)){const value=await check();if(value)return value;if(Date.now()>end)throw new Error('Timed out waiting for '+what)}
}
export const write=(dir,files)=>{for(const [name,content] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),content)}}

// a job (open folder, clone, sync …): POST, then its result or error
export async function job(url,body){
  const started=await post(url,body);const {jobId}=await started.json();assert(jobId,`${url}: ${started.status}`)
  for(;;){const state=await (await request(`/git/job/${jobId}`)).json();if(state.done)return state;await sleep(200)}
}
export const ok=async(url,body)=>{const {result,error}=await job(url,body);assert(!error,`${url}: ${JSON.stringify(error)}`);return result}

// the project's file paths; a path's entity { id, type, rootFolder, rootDoc } (undefined: none)
export const paths=async project=>(await (await request(`/project/${project}/entities`)).json()).entities.map(e=>e.path.slice(1)).sort()
export async function entity(project,file){
  const walk=(folder,prefix)=>[...folder.docs.map(d=>[prefix+d.name,d._id,'doc']),...folder.fileRefs.map(f=>[prefix+f.name,f._id,'file']),...folder.folders.flatMap(f=>walk(f,prefix+f.name+'/'))]
  const p=await db.collection('projects').findOne({_id:new ObjectId(project)});const found=walk(p.rootFolder[0],'').find(([name])=>name===file)
  return found&&{id:String(found[1]),type:found[2],rootFolder:String(p.rootFolder[0]._id),rootDoc:String(p.rootDoc_id)}
}
const updater=`http://${host}:3003`
export async function setDoc(project,file,text){
  const r=await fetch(`${updater}/project/${project}/doc/${(await entity(project,file)).id}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({lines:text.split('\n'),source:'check',user_id:null,undoing:false})})
  assert(r.ok,await r.text())
}
export const docText=async(project,file)=>(await (await fetch(`${updater}/project/${project}/doc/${(await entity(project,file)).id}`)).json()).lines.join('\n')
export async function upload(project,name,bytes){
  const form=new FormData();form.set('name',name);form.set('qqfile',new Blob([bytes]),name)
  const r=await request(`/Project/${project}/upload?folder_id=${(await entity(project,'main.tex')).rootFolder}`,{method:'POST',headers:{'x-csrf-token':csrf},body:form})
  assert.equal(r.status,200,await r.text())
}
export const remove=async(project,file)=>{const e=await entity(project,file);assert.equal((await request(`/project/${project}/${e.type}/${e.id}`,{method:'DELETE',headers:{'x-csrf-token':csrf}})).status,204)}
export const rename=async(project,file,name)=>{const e=await entity(project,file);assert.equal((await post(`/project/${project}/${e.type}/${e.id}/rename`,{name})).status,204)}

// An editor of the project, as the browser's: joins docs, types (one update in flight at a time,
// each sent at the version it was made on) and records what the server sends ({ name, args, at }).
export async function editor(project){
  const handshake=await request(`/socket.io/1/?projectId=${project}`);assert.equal(handshake.status,200)
  const sid=(await handshake.text()).split(':')[0]
  const ws=new WebSocket(`${base.replace(/^http/,'ws')}/socket.io/1/websocket/${sid}?projectId=${project}`,{headers:{cookie:cookie()}})
  const send=packet=>ws.send(io.parser.encodePacket(packet)),pending=new Map(),versions=new Map(),events=[]
  let sequence=0
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('The editor did not join')),10000)
    ws.on('error',reject)
    ws.on('message',data=>{
      const packet=io.parser.decodePacket(data.toString())
      if(packet.type==='heartbeat')send({type:'heartbeat'})
      if(packet.type==='ack'&&pending.has(packet.ackId)){pending.get(packet.ackId)(packet.args);pending.delete(packet.ackId)}
      if(packet.type!=='event')return
      const [update]=packet.args??[]
      if(packet.name==='otUpdateApplied')versions.set(update.doc,update.v+1)
      events.push({name:packet.name,args:packet.args,at:Date.now()})
      if(packet.name==='joinProjectResponse'){clearTimeout(timer);resolve()}
      if(packet.name==='connectionRejected'){clearTimeout(timer);reject(new Error(JSON.stringify(packet.args)))}
      if(packet.name==='desktop:prepare-shutdown')send({type:'ack',ackId:packet.id,args:[]})
    })
  })
  const call=(name,...args)=>new Promise((resolve,reject)=>{
    const id=String(++sequence),timer=setTimeout(()=>{pending.delete(id);reject(new Error(name+' timed out'))},10000)
    pending.set(id,([error,...result])=>{clearTimeout(timer);error?reject(new Error(JSON.stringify(error))):resolve(result)})
    send({type:'event',id,ack:'data',name,args})
  })
  return {
    events,
    close:()=>ws.close(),
    async join(doc){const [lines,version]=await call('joinDoc',doc,-1,{});versions.set(doc,version);return lines.join('\n')},
    async type(doc,op){
      const sent=Date.now()
      await call('applyOtUpdate',doc,{v:versions.get(doc),op})
      await until(()=>events.some(e=>e.name==='otUpdateApplied'&&e.at>=sent&&e.args[0].doc===doc&&!e.args[0].op),'the update applied')
    },
  }
}
