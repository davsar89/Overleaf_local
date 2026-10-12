import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const source=path.join(root,'upstream'),stage=path.join(root,'staged/server')
const publicPrefix='services/web/public/'
const assets=new Set(Object.values(JSON.parse(fs.readFileSync(path.join(source,publicPrefix,'manifest.json')))).filter(value=>typeof value==='string').map(value=>value.replace(/^\//,'')))
if(fs.existsSync(stage)){
 if(fs.realpathSync(stage)!==stage)throw new Error('Refusing to replace redirected staging directory')
 fs.rmSync(stage,{recursive:true,force:true})
}
const pnp=createRequire(import.meta.url)(path.join(source,'.pnp.cjs'))
const visited=new Set(),archives=new Set(),unplugged=new Set()
function visit(locator){
 const key=JSON.stringify(locator);if(visited.has(key))return;visited.add(key)
 const info=pnp.getPackageInformation(locator);if(!info)return
 const location=info.packageLocation
 const zip=location.match(/([^/\\]+\.zip)(?:[/\\])/);if(zip)archives.add(zip[1])
 const unpacked=location.match(/[\\/]unplugged[\\/]([^\\/]+)/);if(unpacked)unplugged.add(unpacked[1])
 let allowed
 if(locator.reference.startsWith('workspace:')){
  const pkg=JSON.parse(fs.readFileSync(path.join(location,'package.json')))
  allowed=new Set([...Object.keys(pkg.dependencies||{}),...Object.keys(pkg.optionalDependencies||{}),...Object.keys(pkg.peerDependencies||{})])
 }
 for(const [name,reference] of info.packageDependencies){
  if(reference===null||(allowed&&!allowed.has(name)))continue
  visit(Array.isArray(reference)?{name:reference[0],reference:reference[1]}:{name,reference})
 }
}
for(const part of ['services/web','services/clsi','services/chat','services/docstore','services/document-updater','services/filestore','services/history-v1','services/notifications','services/project-history','services/real-time','tools/migrations'])visit(pnp.findPackageLocator(path.join(source,part)+'/'))
fs.mkdirSync(stage,{recursive:true})
function sourceFilter(file){
 const rel=path.relative(source,file).replaceAll('\\','/')
 if(rel.startsWith(publicPrefix)&&/-[a-f0-9]{20,}\./.test(path.basename(file))&&!assets.has(rel.slice(publicPrefix.length)))return false
 if('services/clsi/test/smoke/js/SmokeTests.js'.startsWith(rel))return true
 if(/(^|\/)(test|tests|cypress|\.git|\.cache|logs|coverage)(\/|$)/.test(rel)||rel.endsWith('.log'))return false
 // Native object files are build-only; their long paths also break NSIS upgrades.
 if(/^\.yarn\/unplugged\/.*\/build\/Release\/(obj|obj\.target|\.deps)(?:\/|$)/.test(rel))return false
 if(rel.startsWith('.yarn/cache/'))return archives.has(path.basename(file))
 if(rel.startsWith('.yarn/unplugged/'))return unplugged.has(rel.split('/')[2])
 return true
}
console.log(`Staging ${archives.size} dependency archives and ${unplugged.size} unpacked packages.`)
fs.cpSync(source,path.join(stage,'upstream'),{recursive:true,filter:sourceFilter})
for(const asset of assets)if(!fs.existsSync(path.join(stage,'upstream',publicPrefix,asset)))throw new Error(`Missing frontend asset: ${asset}`)
for(const dir of ['scripts','config'])fs.cpSync(path.join(root,dir),path.join(stage,dir),{recursive:true})
fs.cpSync(path.join(root,'test/fixtures'),path.join(stage,'test/fixtures'),{recursive:true})
// TeX Live's bin holds relative symlinks; by default cpSync would point them at this checkout.
fs.cpSync(path.join(root,'runtime'),path.join(stage,'runtime'),{recursive:true,verbatimSymlinks:true,filter:file=>{
 const rel=path.relative(path.join(root,'runtime'),file).replaceAll('\\','/')
 if(/(^|\/)(yarn|miktexsetup)(\/|$)/.test(rel)||/\.pdb$/.test(rel))return false
 if(/mongo\/.+\/bin\/(mongos(\.exe)?|vc_redist\.x64\.exe|Install-Compass\.ps1|install_compass)$/.test(rel))return false
 if(/node\/.+\/node_modules/.test(rel))return false
 // Linux Node: headers, docs, and npm's links into the dropped node_modules
 if(/node\/[^/]+\/(include|share)(\/|$)/.test(rel)||/node\/[^/]+\/bin\/(npm|npx|corepack)$/.test(rel))return false
 if(/perl\/(cpan|data)(\/|$)/.test(rel))return false
 if(/perl\/c\/(lib|include|share)(\/|$)/.test(rel))return false
 if(/perl\/c\/bin\/[^/]+$/.test(rel)&&!rel.endsWith('.dll'))return false
 if(/tex\/texmfs\/data\/miktex\/(log|tmp)(\/|$)/.test(rel))return false
 if(/tex\/texmfs\/(config|data)\/fontconfig(\/|$)/.test(rel)||/tex\/texmfs\/data\/luatex-cache(\/|$)/.test(rel))return false
 return true
}})
// MiKTeX obtains an anonymous, short-lived repository API token. Never ship it.
function scrub(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,item.name);if(item.isDirectory())scrub(p);else if(/\.ini$/.test(p)){const text=fs.readFileSync(p,'utf8');fs.writeFileSync(p,text.replace(/^AuthToken(?:NotValidAfter)?=.*\r?\n/gm,''))}}}
if(fs.existsSync(path.join(stage,'runtime/tex/texmfs/config')))scrub(path.join(stage,'runtime/tex/texmfs/config'))
if(process.platform==='win32'){
 const installed=path.join(process.env.LOCALAPPDATA,'Programs/Local Overleaf Desktop/resources/server')
 for(const file of fs.readdirSync(stage,{recursive:true}))if(path.join(installed,file).length>=260)throw new Error(`Installer path is too long: ${file}`)
}
fs.writeFileSync(path.join(root,'staged/dependencies.json'),JSON.stringify({archives:[...archives].sort(),unplugged:[...unplugged].sort()},null,2))
fs.copyFileSync(path.join(root,'staged/dependencies.json'),path.join(stage,'config/dependencies.json'))
console.log('Distribution staged without personal profiles or repository tokens.')
