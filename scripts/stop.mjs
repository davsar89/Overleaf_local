import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
// Same profile resolution as start.mjs.
const profile=path.resolve(process.env.OVERLEAF_DESKTOP_PROFILE || (process.argv.includes('--dev')?path.join(root,'.dev-profile'):process.platform==='win32'?path.join(process.env.LOCALAPPDATA,'LocalOverleafDesktop'):path.join(process.env.XDG_DATA_HOME||path.join(process.env.HOME,'.local/share'),'LocalOverleafDesktop')))
const control=JSON.parse(fs.readFileSync(path.join(profile,'control.json')))
// The launcher answers once documents are saved, or refuses (409) and keeps running.
const response=await fetch(`http://127.0.0.1:${control.port}/stop`,{method:'POST',headers:{authorization:`Bearer ${control.token}`}})
const message=await response.text()
if(!response.ok)throw new Error(message||'Shutdown request failed: '+response.status)
console.log(message)
// Wait for the launcher to exit. It exits after the databases stop, or after waiting 5 s for each.
const alive=pid=>{try{process.kill(pid,0);return true}catch(error){return error.code==='EPERM'}}
const deadline=Date.now()+120000
while(control.pid&&alive(control.pid)){
  if(Date.now()>deadline)throw new Error(`Overleaf (PID ${control.pid}) is still stopping after 120 s; see its logs`)
  await new Promise(resolve=>setTimeout(resolve,250))
}
console.log('Stopped.')
