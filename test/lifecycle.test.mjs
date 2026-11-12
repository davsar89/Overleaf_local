import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {command,prepareShutdown,drainRequests} from '../upstream/libraries/desktop-runtime/lifecycle.mjs'
import {firstFreePort} from '../upstream/libraries/desktop-runtime/process.mjs'
import net from 'node:net'

test('IPC waits for the matching acknowledgement and rejects lost services',async()=>{
  const child=new EventEmitter();child.connected=true
  let message,finished=false
  child.send=(m,cb)=>{message=m;cb()}
  const pending=command(child,'flush',1000).then(()=>{finished=true})
  child.emit('message',{type:'desktop-result',id:message.id+1})
  await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false)
  child.emit('message',{type:'desktop-result',id:message.id});await pending
  assert.equal(child.listenerCount('message'),0)
  const exited=command(child,'prepare');child.emit('exit',1)
  await assert.rejects(exited,/exited/)
  await assert.rejects(command(child,'prepare',5),/Timed out/)
  assert.equal(child.listenerCount('message'),0)
})

test('saving waits for clients and compilation cancellation, then folders, documents, history',async()=>{
  const calls=[];let savedClient,cancelledCompile
  const saving=prepareShutdown(async(name,action)=>{
    calls.push(`${name}:${action}`)
    if(name==='real-time')await new Promise(resolve=>{savedClient=resolve})
    if(name==='clsi')await new Promise(resolve=>{cancelledCompile=resolve})
  })
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,3)
  savedClient();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,3)
  cancelledCompile();await saving
  assert.deepEqual(calls.slice(3),['web:flush','document-updater:flush','project-history:flush'])
})

test('failed client acknowledgement or flush resumes the workspace without committing',async()=>{
  for(const failure of ['real-time:prepare','document-updater:flush','project-history:flush']){
    const calls=[]
    await assert.rejects(prepareShutdown(async(name,action)=>{
      const key=`${name}:${action}`;calls.push(key);if(key===failure)throw new Error('save failed')
    }),/save failed/)
    assert.deepEqual(calls.slice(-3),['web:resume','real-time:resume','clsi:resume'])
    assert(!calls.some(c=>c.endsWith(':commit')))
    if(failure==='real-time:prepare')assert(!calls.includes('document-updater:flush'))
  }
})

test('public requests finish before saving; new writes are blocked and resume restores them',async()=>{
  let middleware
  const {prepare,resume}=drainRequests({use(fn){middleware=fn}})
  const res=new EventEmitter();let next=0,finished=false
  middleware({method:'POST'},res,()=>next++)
  const pending=prepare().then(()=>{finished=true})
  const rejected={status(code){assert.equal(code,503);return this},json(){}}
  middleware({method:'POST'},rejected,()=>assert.fail('Write admitted during shutdown'))
  middleware({method:'GET'},rejected,()=>next++)
  await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false)
  res.writableFinished=true;res.emit('finish');await pending
  resume();middleware({method:'POST'},res,()=>next++);assert.equal(next,3)
  const aborted=prepare();res.writableFinished=false;res.emit('close')
  await assert.rejects(aborted,/interrupted/);resume()
})

test('the window takes the next free port when another program holds the default one',async()=>{
  const held=net.createServer();await new Promise(resolve=>held.listen(0,'127.0.0.1',resolve))
  const port=held.address().port
  try{assert.ok(await firstFreePort('127.0.0.1',port)>port)}
  finally{await new Promise(resolve=>held.close(resolve))}
  assert.equal(await firstFreePort('127.0.0.1',port),port)
})
