import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

if(process.platform!=='win32')throw new Error('Build the Windows installer on Windows.')
const root=fileURLToPath(new URL('..',import.meta.url))
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')))
const env={...process.env,ELECTRON_BUILDER_COMPRESSION_LEVEL:'1'}
function run(script,args=[]){
 const result=spawnSync(process.execPath,[path.join(root,script),...args],{cwd:root,env,stdio:'inherit',windowsHide:true})
 if(result.error)throw result.error
 if(result.status!==0)process.exit(result.status||1)
}
// electron-builder may reuse an interrupted archive just because its timestamp is newer.
// Delete only this version's known intermediate archives, never completed installers.
for(const ext of ['zip','7z'])fs.rmSync(path.join(root,'dist',`${pkg.name}-${pkg.version}-x64.nsis.${ext}`),{force:true})
run('scripts/stage.mjs')
run('scripts/check-windows-package.mjs',['staged/server'])
run('node_modules/electron-builder/cli.js',['--win','nsis'])
