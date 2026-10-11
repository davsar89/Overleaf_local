import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const upstream=path.join(root,'upstream')
createRequire(import.meta.url)(path.join(upstream,'.pnp.cjs')).setup()
const require=createRequire(path.join(upstream,'services/web/package.json'))
function run(args){
 const result=spawnSync(process.execPath,['--require',path.join(upstream,'.pnp.cjs'),'--import',pathToFileURL(path.join(upstream,'.pnp.register.mjs')).href,...args],{
  cwd:path.join(upstream,'services/web'),windowsHide:true,stdio:'inherit',env:{...process.env,NODE_ENV:'production',NODE_OPTIONS:'',OVERLEAF_CONFIG:path.join(root,'config/overleaf.cjs'),OVERLEAF_DESKTOP_PROFILE:path.join(root,'.dev-profile'),OVERLEAF_INTERNAL_HOST:'127.0.0.3'}
 })
 if(result.error)throw result.error
 return result.status||0
}
// Then the precompiled pug views: with NODE_ENV=production the server loads
// app/views/**/*.js at boot without comparing them to the .pug sources.
process.exitCode=run([require.resolve('webpack-cli/bin/cli.js'),'--config','webpack.config.desktop.cjs'])||run(['app/src/infrastructure/Views.mjs'])
