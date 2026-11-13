// Run against a staged or installed server directory; does not modify it.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('..',import.meta.url))
const server=path.resolve(process.argv[2]||'dist/win-unpacked/resources/server')
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')))
assert.equal(pkg.build.nsis.useZip,true)
assert.equal(pkg.build.nsis.differentialPackage,false)
for(const dir of ['x86_64-w64-mingw32','libexec'])assert(!fs.existsSync(path.join(server,'runtime/perl/c',dir)),`Compiler tree shipped: ${dir}`)
for(const name of fs.readdirSync(path.join(root,'runtime/perl/c/bin')).filter(n=>n.endsWith('.dll'))){
 assert.equal(fs.statSync(path.join(server,'runtime/perl/c/bin',name)).size,fs.statSync(path.join(root,'runtime/perl/c/bin',name)).size,`Missing or truncated Perl DLL: ${name}`)
}
assert(fs.existsSync(path.join(server,'runtime/perl/licenses')),'Keep Perl licenses')
// Preserve every bundled TeX program, font, package and conversion file.
const tex='runtime/tex/texmfs/install'
for(const name of fs.readdirSync(path.join(root,tex),{recursive:true})){
 const source=fs.statSync(path.join(root,tex,name))
 if(source.isFile())assert.equal(fs.statSync(path.join(server,tex,name)).size,source.size,`TeX file changed: ${name}`)
}
const perl=path.join(server,'runtime/perl/perl/bin/perl.exe')
const result=spawnSync(perl,['-MFile::HomeDir','-MYAML::Tiny','-e','print "Perl runtime OK\\n"'],{encoding:'utf8',windowsHide:true,env:{...process.env,PATH:[path.dirname(perl),path.join(server,'runtime/perl/c/bin'),path.join(process.env.SystemRoot,'System32')].join(';')}})
assert.equal(result.status,0,result.error?.message||result.stderr)
console.log('Windows package OK: direct ZIP extraction, no compiler trees, Perl DLLs/modules/licenses and complete TeX tree retained.')
