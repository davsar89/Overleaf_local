import {spawnSync} from 'node:child_process'
export function killProcessTree(pid, signal='SIGTERM') {
  if(!Number.isInteger(pid)||pid<=0)throw new Error('Invalid child PID')
  if(process.platform==='win32'){const r=spawnSync('taskkill.exe',['/PID',String(pid),'/T','/F'],{windowsHide:true});if(r.error)throw r.error}
  else process.kill(-pid,signal)
}
