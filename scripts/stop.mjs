import fs from 'node:fs'
import path from 'node:path'
const profile=path.resolve(process.env.OVERLEAF_DESKTOP_PROFILE || (process.argv.includes('--dev')?'.dev-profile':path.join(process.env.LOCALAPPDATA,'LocalOverleafDesktop')))
const control=JSON.parse(fs.readFileSync(path.join(profile,'control.json')))
const response=await fetch(`http://127.0.0.1:${control.port}/stop`,{method:'POST',headers:{authorization:`Bearer ${control.token}`}})
if(!response.ok)throw new Error('Shutdown request failed: '+response.status)
console.log('Saving and stopping Overleaf.')
