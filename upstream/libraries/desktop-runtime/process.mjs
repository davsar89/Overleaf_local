import {spawn,spawnSync} from 'node:child_process'
export function killProcessTree(pid, signal='SIGTERM') {
  if(!Number.isInteger(pid)||pid<=0)throw new Error('Invalid child PID')
  if(process.platform==='win32'){const r=spawnSync('taskkill.exe',['/PID',String(pid),'/T','/F'],{windowsHide:true});if(r.error)throw r.error}
  else process.kill(-pid,signal)
}
// Runs a bundled tool in `cwd` until it exits or `signal` aborts (timeout or closed request).
// Abort kills the whole process tree (epstopdf runs Ghostscript as a child). Keeps the output's
// last 8 KB: tools can be chatty, and the output ends up in the log.
export function runTool(command, args, cwd, signal) {
  return new Promise((resolve,reject)=>{
    const proc=spawn(command,args,{cwd,detached:process.platform!=='win32',windowsHide:true,stdio:['ignore','pipe','pipe']})
    let output=''
    const collect=data=>{output=(output+data).slice(-8192)}
    proc.stdout.setEncoding('utf8').on('data',collect);proc.stderr.setEncoding('utf8').on('data',collect)
    const stop=()=>{try{killProcessTree(proc.pid)}catch(error){collect(`\n[could not stop ${command}: ${error.message}]`)}}
    signal.addEventListener('abort',stop,{once:true})
    if(signal.aborted)stop() // aborted before the tool started
    proc.once('error',error=>{signal.removeEventListener('abort',stop);reject(error)})
    proc.once('close',code=>{signal.removeEventListener('abort',stop);resolve({code,output})})
  })
}
