// Local launcher IPC only. No HTTP endpoint or dependency on Electron.
let sequence=0, listening=false
const handlers={}
export function registerCommands(commands){
  Object.assign(handlers,commands)
  if(listening)return
  listening=true
  process.on('message',async message=>{
    if(message?.type!=='desktop-command')return
    let error
    try{
      if(!handlers[message.command])throw new Error(`Unsupported command: ${message.command}`)
      await handlers[message.command]()
    }catch(e){error=e.message}
    if(process.connected)process.send({type:'desktop-result',id:message.id,error})
  })
}

export function command(child,name,timeout=15000){
  if(!child)return Promise.reject(new Error(`Service unavailable during ${name}`))
  return new Promise((resolve,reject)=>{
    const id=++sequence
    const finish=error=>{clearTimeout(timer);child.off('message',onMessage);child.off('exit',onExit);error?reject(error):resolve()}
    const onMessage=m=>{if(m?.type==='desktop-result'&&m.id===id)finish(m.error?new Error(`${name}: ${m.error}`):null)}
    const onExit=()=>finish(new Error(`Service exited during ${name}`))
    const timer=setTimeout(()=>finish(new Error(`Timed out waiting for ${name}; shutdown was not confirmed`)),timeout)
    child.on('message',onMessage);child.once('exit',onExit)
    if(!child.connected){finish(new Error(`Service unavailable during ${name}`));return}
    child.send({type:'desktop-command',id,command:name},error=>{if(error)finish(error)})
  })
}

export async function prepareShutdown(call){
  const producers=['web','real-time','clsi']
  try{
    const results=await Promise.allSettled(producers.map(name=>call(name,'prepare')))
    const failure=results.find(r=>r.status==='rejected')
    if(failure)throw failure.reason
    await call('web','flush') // the last edits reach the projects' folders
    await call('document-updater','flush')
    await call('project-history','flush')
  }catch(error){
    await Promise.allSettled(producers.map(name=>call(name,'resume')))
    throw error
  }
}

export function drainRequests(...routers){
  let paused=false
  const pending=new Set()
  const middleware=(req,res,next)=>{
    if(['GET','HEAD','OPTIONS'].includes(req.method))return next()
    if(paused)return res.status(503).json({message:'The local workspace is closing. Please retry shortly.'})
    let done,fail
    const finished=new Promise((resolve,reject)=>{done=resolve;fail=reject})
    finished.catch(()=>{})
    pending.add(finished)
    const finish=()=>{pending.delete(finished);res.writableFinished?done():fail(new Error('A request was interrupted before saving was confirmed'));res.off('finish',finish);res.off('close',finish)}
    res.once('finish',finish);res.once('close',finish)
    next()
  }
  for(const router of routers)router.use(middleware)
  const commands={prepare:async()=>{paused=true;await Promise.all([...pending])},resume:()=>{paused=false}}
  registerCommands(commands)
  return commands
}
