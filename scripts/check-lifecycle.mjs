// Compare the same profile and service tree before/after a change. No project edits.
import fs from 'node:fs'
import path from 'node:path'
import {fork,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const [serverRoot,profile,label='current',count='5']=process.argv.slice(2)
assert(serverRoot&&profile,'Usage: node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE LABEL [RUNS]')
assert(/^[\w-]+$/.test(label));assert(Number(count)>0&&Number(count)<=10)
const config=JSON.parse(fs.readFileSync(path.join(serverRoot,'config/runtime.json'))),runtime={...config,...config[process.platform]}
const output=path.resolve('.dev-profile/verification');fs.mkdirSync(output,{recursive:true})
const log=fs.openSync(path.join(output,`lifecycle-${label}.log`),'a')
const results=[]
const workflow={}
for(let run=1;run<=Number(count);run++){
  const start=performance.now()
  const child=fork(path.join(serverRoot,'scripts/start.mjs'),[],{execPath:path.join(serverRoot,'runtime',runtime.node),env:{...process.env,OVERLEAF_DESKTOP_PROFILE:path.resolve(profile)},windowsHide:true,stdio:['ignore',log,log,'ipc']})
  const exited=once(child,'exit')
  if(label==='cancel-startup'){
    let cancelled=false
    child.on('message',m=>{if(!cancelled&&m.type==='progress'&&m.step>=3){cancelled=true;child.send('shutdown');child.send('shutdown')}})
    const [code]=await exited;assert(cancelled);assert.equal(code,0)
    console.log('PASS repeated close during startup: all started services stopped')
    continue
  }
  const ready=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Startup exceeded its deadline; see lifecycle log')),label==='fresh-profile'?600000:180000)
    child.on('message',m=>{if(m.type==='ready'){clearTimeout(timer);resolve(m)}})
    child.once('exit',code=>{clearTimeout(timer);reject(new Error(`Startup exited ${code}`))})
  })
  const response=await fetch(ready.url+'/project');assert.equal(response.status,200);assert((await response.text()).includes('ol-csrfToken'))
  const httpReadyMs=Math.round(performance.now()-start)
  if(label==='workflows')await checkWorkflows(child,ready.url,run)
  const stop=performance.now()
  if(label==='stop-cli'){
    // The terminal path: stop.mjs reports the save, then waits for the launcher to exit.
    const r=spawnSync(process.execPath,[path.join(serverRoot,'scripts/stop.mjs')],{env:{...process.env,OVERLEAF_DESKTOP_PROFILE:path.resolve(profile)},windowsHide:true,encoding:'utf8'})
    assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/Saved; stopping services\.\r?\nStopped\./)
  }else child.send('shutdown')
  const [code]=await exited;assert.equal(code,0,'Unclean shutdown; see lifecycle log')
  const result={run,httpReadyMs,exitMs:Math.round(performance.now()-stop)}
  results.push(result);console.log(JSON.stringify(result))
  fs.writeFileSync(path.join(output,`lifecycle-${label}.json`),JSON.stringify(results,null,2))
}
fs.closeSync(log)

async function checkWorkflows(child,base,run){
  const require=createRequire(path.resolve('upstream/services/real-time/package.json'))
  createRequire(import.meta.url)(path.resolve('upstream/.pnp.cjs')).setup()
  const io=require('socket.io-client'),WebSocket=createRequire(require.resolve('socket.io-client'))('ws')
  const page=await fetch(base+'/project'),html=await page.text()
  const cookie=page.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
  const csrf=html.match(/name="ol-csrfToken" content="([^"]+)"/)[1]
  const request=(url,options={})=>fetch(base+url,{...options,headers:{cookie,'x-csrf-token':csrf,...options.headers}})
  function runCheck(script,id){
    const r=spawnSync(process.execPath,[script,...(id?[id]:[])],{env:{...process.env,OVERLEAF_CHECK_URL:base},windowsHide:true,encoding:'utf8',maxBuffer:4*1024*1024})
    assert.equal(r.status,0,r.stderr+r.stdout);console.log(r.stdout.trim())
  }
  if(run===1){runCheck('scripts/check.mjs');workflow.id=JSON.parse(fs.readFileSync(path.join(output,'result.json'))).projectId}
  async function editor(){
    const handshake=await request(`/socket.io/1/?projectId=${workflow.id}`);assert.equal(handshake.status,200)
    const sid=(await handshake.text()).split(':')[0]
    const ws=new WebSocket(base.replace('http:','ws:')+`/socket.io/1/websocket/${sid}?projectId=${workflow.id}`,{headers:{Cookie:cookie}})
    let sequence=0;const pending=new Map(),client={prepare:async()=>{},ws}
    const joined=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Editor did not join')),10000)
      ws.on('error',reject)
      ws.on('message',async data=>{
        const packet=io.parser.decodePacket(data.toString())
        const send=p=>ws.send(io.parser.encodePacket(p))
        if(packet.type==='heartbeat')send({type:'heartbeat'})
        if(packet.type==='ack'&&pending.has(packet.ackId)){pending.get(packet.ackId)(packet.args);pending.delete(packet.ackId)}
        if(packet.name==='joinProjectResponse'){clearTimeout(timer);client.project=packet.args[0].project;resolve(client)}
        if(packet.name==='connectionRejected'){clearTimeout(timer);reject(new Error(JSON.stringify(packet.args)))}
        if(packet.name==='desktop:prepare-shutdown'&&client.prepare){
          let error;try{await client.prepare()}catch(e){error=e.message}
          send({type:'ack',ackId:packet.id,args:error?[error]:[]})
        }
      })
    })
    client.call=(name,...args)=>new Promise((resolve,reject)=>{
      const id=String(++sequence),timer=setTimeout(()=>{pending.delete(id);reject(new Error(name+' timed out'))},10000)
      pending.set(id,([error,...result])=>{clearTimeout(timer);error?reject(new Error(JSON.stringify(error))):resolve(result)})
      ws.send(io.parser.encodePacket({type:'event',id,ack:'data',name,args}))
    })
    return joined
  }
  const first=await editor()
  const docs=[]
  function collect(folder){docs.push(...folder.docs);for(const f of folder.folders)collect(f)}
  first.project.rootFolder.forEach(collect)
  if(run===1){
    const second=await editor();second.prepare=null
    const rejected=new Promise(resolve=>{const handler=m=>{if(m.type==='shutdown-error'){child.off('message',handler);resolve(m)}};child.on('message',handler)})
    child.send('shutdown');assert.match((await rejected).message,/editor|saving/i)
    const stillOpen=await request('/project');assert.equal(stillOpen.status,200);await stillOpen.body.cancel()
    console.log('PASS unresponsive editor: shutdown refused and workspace resumed')
    const records=[]
    for(const [index,doc] of docs.entries()){
      const client=index?second:first,[lines,version]=await client.call('joinDoc',doc._id,-1,{})
      records.push({client,id:doc._id,source:lines.join('\n'),version,name:doc.name})
    }
    const main=records.find(r=>r.name==='main.tex')
    const loop='\\AtBeginDocument{\\loop\\iftrue\\repeat}\n'
    await main.client.call('applyOtUpdate',main.id,{v:main.version++,op:[{p:0,i:loop}]})
    let compiling=true
    workflow.compile=request(`/project/${workflow.id}/compile`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({stopOnFirstError:true})}).then(r=>r.json()).finally(()=>{compiling=false})
    await new Promise(resolve=>setTimeout(resolve,1500));assert(compiling,'Looping compilation should still be running')
    workflow.expected={}
    for(const [index,client] of [first,second].entries())client.prepare=async()=>{
      await new Promise(resolve=>setTimeout(resolve,250))
      for(const record of records.filter(r=>r.client===client)){
        if(record===main)await client.call('applyOtUpdate',record.id,{v:record.version++,op:[{p:0,d:loop}]})
        const marker=`\n% lifecycle client ${index+1} saved before exit\n`
        await client.call('applyOtUpdate',record.id,{v:record.version++,op:[{p:record.source.length,i:marker}]})
        workflow.expected[record.id]=record.source+marker
      }
    }
    workflow.compile.catch(()=>{})
    console.log('Prepared two editors with delayed edits and an active looping compilation')
  }else{
    for(const doc of docs){const [lines]=await first.call('joinDoc',doc._id,-1,{});assert.equal(lines.join('\n'),workflow.expected[doc._id])}
    const compiled=await workflow.compile.catch(()=>({status:'cancelled'}));assert.notEqual(compiled.status,'success')
    runCheck('scripts/check-existing.mjs',workflow.id)
    first.ws.close();await once(first.ws,'close')
    const removed=await request(`/Project/${workflow.id}`,{method:'DELETE'});assert.equal(removed.status,200);await removed.body?.cancel()
    console.log('PASS exact multi-file persistence, history, compilation cancellation, PDF and cleanup')
  }
}
